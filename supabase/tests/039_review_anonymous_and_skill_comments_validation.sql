-- Staging only. Uses one completed order, acts as the browser role and rolls back.
begin;

do $test$
declare
  v_order public.orders%rowtype;
  v_list jsonb;
  v_seen integer;
begin
  select o.* into v_order from public.orders o
  join public.professional_profiles p on p.user_id = o.professional_id
  where o.status = 'completed' limit 1;
  if v_order.id is null then raise exception 'TEST_FIXTURE: no completed order'; end if;
  delete from public.reviews where reviewed_user_id = v_order.professional_id;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_order.client_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_order.client_id::text, true);
  set local role authenticated;
  begin
    insert into public.reviews (order_id, reviewer_id, reviewed_user_id, rating, criteria_comments, status)
    values (v_order.id, v_order.client_id, v_order.professional_id, 5, '{"outro":"x"}', 'published');
    raise exception 'TEST_FAILED: unknown skill comment';
  exception when check_violation then null;
  end;
  insert into public.reviews (order_id, reviewer_id, reviewed_user_id, rating, criteria, criteria_comments, anonymous, status)
  values (v_order.id, v_order.client_id, v_order.professional_id, 5,
    '{"qualidade":5}', '{"qualidade":"Acabamento ótimo."}', true, 'published');
  select count(*) into v_seen from public.reviews where order_id = v_order.id;
  if v_seen <> 1 then raise exception 'TEST_FAILED: author must see own review'; end if;
  reset role;

  -- The reviewed professional and visitors cannot read the row itself.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_order.professional_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_order.professional_id::text, true);
  set local role authenticated;
  select count(*) into v_seen from public.reviews where order_id = v_order.id;
  if v_seen <> 0 then raise exception 'TEST_FAILED: professional sees anonymous row'; end if;
  reset role;

  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  select count(*) into v_seen from public.reviews where order_id = v_order.id;
  if v_seen <> 0 then raise exception 'TEST_FAILED: visitor sees anonymous row'; end if;
  v_list := public.list_professional_reviews(v_order.professional_id);
  reset role;

  if v_list -> 'items' -> 0 ->> 'author' <> 'Anônimo'
    or v_list -> 'items' -> 0 ->> 'serviceTitle' is not null
    or v_list -> 'items' -> 0 -> 'criteriaComments' ->> 'qualidade' <> 'Acabamento ótimo.' then
    raise exception 'TEST_FAILED: public list %', v_list;
  end if;
  if exists (
    select 1 from public.notifications
    where user_id = v_order.professional_id and type = 'review_received' and created_at = now()
      and (actor_id is not null or order_id is not null)
  ) then
    raise exception 'TEST_FAILED: notification reveals the author';
  end if;
end;
$test$;

select 'review anonymity validation passed' as result;

rollback;
