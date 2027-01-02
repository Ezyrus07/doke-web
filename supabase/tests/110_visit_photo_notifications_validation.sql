-- Avisos no sino: horário e foto chegam só na outra pessoa. Tudo é desfeito.
begin;
do $$
declare
  v_client uuid := gen_random_uuid();
  v_id uuid;
  v_pro uuid;
  v_order uuid := gen_random_uuid();
  v_count int;
begin
  v_id := v_client;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, last_sign_in_at)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', 'bell-' || replace(v_id::text, '-', '') || '@conta.invalid', 'x', '{}', '{"name":"Teste"}', now(), now(), now());
  perform private.materialize_auth_account(v_id);
  select user_id into v_pro from public.professional_profiles where setup_status = 'active' and verification_status = 'verified' limit 1;
  set local session_replication_role = replica;
  insert into public.orders (id, client_id, professional_id, title, status, service_id, service_version_id, service_snapshot, metadata)
  select v_order, v_client, v_pro, 'Teste', 'in_progress', s.id, s.approved_version_id, '{}'::jsonb, '{}'::jsonb
  from public.services s where s.approved_version_id is not null limit 1;
  set local session_replication_role = origin;

  perform set_config('request.jwt.claims', json_build_object('sub', v_client, 'role', 'authenticated')::text, true);
  perform public.propose_order_visit(v_order, now() + interval '2 days');
  assert (select count(*) = 1 from public.notifications where order_id = v_order and type = 'visit_proposed' and user_id = v_pro), 'profissional sem aviso';
  perform set_config('request.jwt.claims', json_build_object('sub', v_pro, 'role', 'authenticated')::text, true);
  perform public.accept_order_visit(v_order, (select starts_at from public.order_visit_times where order_id = v_order));
  assert (select count(*) = 1 from public.notifications where order_id = v_order and type = 'visit_accepted' and user_id = v_client), 'cliente sem aviso';

  insert into public.portfolio_consents (order_id, professional_id, client_id) values (v_order, v_pro, v_client);
  assert (select count(*) = 1 from public.notifications where order_id = v_order and type = 'portfolio_photo_requested' and user_id = v_client), 'sem pedido de foto';
  update public.portfolio_consents set status = 'denied' where order_id = v_order;
  select count(*) into v_count from public.notifications where order_id = v_order;
  assert v_count = 3, 'recusa não deve avisar: ' || v_count;
  update public.portfolio_consents set status = 'allowed' where order_id = v_order;
  assert (select count(*) = 1 from public.notifications where order_id = v_order and type = 'portfolio_photo_allowed' and user_id = v_pro), 'sem autorização';
end $$;
select 'ok' as resultado;
rollback;
