-- Staging only. Uses one completed order, acts as the browser role and rolls back.
begin;

do $test$
declare
  v_order public.orders%rowtype;
  v_list jsonb;
begin
  select o.* into v_order from public.orders o
  join public.professional_profiles p on p.user_id = o.professional_id
  where o.status = 'completed' limit 1;
  if v_order.id is null then raise exception 'TEST_FIXTURE: no completed order'; end if;
  delete from public.reviews where reviewed_user_id = v_order.professional_id;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_order.client_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_order.client_id::text, true);
  set local role authenticated;

  -- Errors: unknown skill, score out of range and unknown tag are refused.
  begin
    insert into public.reviews (order_id, reviewer_id, reviewed_user_id, rating, criteria, status)
    values (v_order.id, v_order.client_id, v_order.professional_id, 5, '{"simpatia":5}', 'published');
    raise exception 'TEST_FAILED: unknown skill';
  exception when check_violation then null;
  end;
  begin
    insert into public.reviews (order_id, reviewer_id, reviewed_user_id, rating, criteria, status)
    values (v_order.id, v_order.client_id, v_order.professional_id, 5, '{"qualidade":9}', 'published');
    raise exception 'TEST_FAILED: score out of range';
  exception when check_violation then null;
  end;
  begin
    insert into public.reviews (order_id, reviewer_id, reviewed_user_id, rating, tags, status)
    values (v_order.id, v_order.client_id, v_order.professional_id, 5, array['Compre agora'], 'published');
    raise exception 'TEST_FAILED: unknown tag';
  exception when check_violation then null;
  end;

  insert into public.reviews (order_id, reviewer_id, reviewed_user_id, rating, criteria, tags, comment, status)
  values (v_order.id, v_order.client_id, v_order.professional_id, 4,
    '{"qualidade":5,"pontualidade":3}', array['Pontual', 'Recomendo'], 'Bom serviço.', 'published');
  reset role;

  -- A visitor without login reads the public list.
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  v_list := public.list_professional_reviews(v_order.professional_id);
  reset role;

  if (v_list ->> 'count')::int <> 1 or (v_list ->> 'average')::numeric <> 4
    or (v_list -> 'criteria' ->> 'qualidade')::numeric <> 5
    or jsonb_array_length(v_list -> 'tags') <> 2 then
    raise exception 'TEST_FAILED: summary %', v_list;
  end if;
  if v_list::text like '%' || v_order.client_id::text || '%' or v_list::text like '%' || v_order.id::text || '%' then
    raise exception 'TEST_FAILED: private ids exposed';
  end if;
end;
$test$;

select 'review criteria validation passed' as result;

rollback;
