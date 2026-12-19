-- Staging only. Uses one completed order, acts as the browser role and rolls back.
begin;

do $test$
declare
  v_order public.orders%rowtype;
  v_outsider uuid;
  v_actor uuid;

  v_average numeric;
  v_count integer;
begin
  select o.* into v_order from public.orders o
  join public.professional_profiles p on p.user_id = o.professional_id
  where o.status = 'completed' limit 1;
  if v_order.id is null then raise exception 'TEST_FIXTURE: no completed order'; end if;
  delete from public.reviews where order_id = v_order.id;
  select id into v_outsider from public.users
  where status = 'active' and role in ('client', 'professional')
    and id not in (v_order.client_id, v_order.professional_id) limit 1;

  -- Without permission: the professional cannot review themself, nor can a third account.
  foreach v_actor in array array[v_order.professional_id, v_outsider] loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_actor, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_actor::text, true);
    begin
      set local role authenticated;
      insert into public.reviews (order_id, reviewer_id, reviewed_user_id, rating, status)
      values (v_order.id, v_actor, v_order.professional_id, 5, 'published');
      raise exception 'TEST_FAILED: review without permission';
    exception when insufficient_privilege or check_violation then null;
    end;
    reset role;
  end loop;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_order.client_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_order.client_id::text, true);
  set local role authenticated;
  insert into public.reviews (order_id, reviewer_id, reviewed_user_id, rating, comment, status)
  values (v_order.id, v_order.client_id, v_order.professional_id, 4, 'Bom serviço.', 'published');
  begin
    insert into public.reviews (order_id, reviewer_id, reviewed_user_id, rating, status)
    values (v_order.id, v_order.client_id, v_order.professional_id, 5, 'published');
    raise exception 'TEST_FAILED: reviewed twice';
  exception when unique_violation then null;
  end;
  begin
    update public.reviews set rating = 1 where order_id = v_order.id;
    raise exception 'TEST_FAILED: review changed';
  exception when insufficient_privilege then null;
  end;
  reset role;

  select average_rating, reviews_count into v_average, v_count
  from public.professional_profiles where user_id = v_order.professional_id;
  if v_count < 1 or v_average <= 0 then raise exception 'TEST_FAILED: average not updated'; end if;
  if not exists (select 1 from public.notifications where event_key = 'review_received:' || v_order.id::text) then
    raise exception 'TEST_FAILED: no notification';
  end if;
end;
$test$;

select 'review metrics validation passed' as result;

rollback;
