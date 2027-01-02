-- Quem enxerga um perfil desativado e o que a exclusão apaga dos pedidos. Tudo é desfeito no fim.
begin;

create temporary table closure_ids (me uuid, friend uuid, stranger uuid, order_id uuid);
grant select on closure_ids to anon, authenticated;

do $$
declare
  v_ids uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  v_order uuid := gen_random_uuid();
  v_id uuid;
begin
  foreach v_id in array v_ids loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, last_sign_in_at)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', 'closure-' || replace(v_id::text, '-', '') || '@conta.invalid', 'x', '{}', '{"name":"Teste"}', now(), now(), now());
    perform private.materialize_auth_account(v_id);
  end loop;
  insert into closure_ids values (v_ids[1], v_ids[2], v_ids[3], v_order);

  -- Pedido antigo, montado sem os gatilhos de criação.
  set local session_replication_role = replica;
  insert into public.orders (id, client_id, professional_id, title, status, service_id, service_version_id, service_snapshot, metadata)
  select v_order, v_ids[1], s.professional_id, 'Teste', 'completed', s.id, s.approved_version_id, '{}'::jsonb,
    '{"clientName":"Teste","locationDetails":"Rua 1","serviceTitle":"Pintura"}'::jsonb
  from public.services s where s.approved_version_id is not null limit 1;
  update closure_ids set friend = (select professional_id from public.orders where id = v_order);
  set local session_replication_role = origin;
end;
$$;

do $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select me from closure_ids), 'role', 'authenticated')::text, true);
  perform public.deactivate_my_account();
end $$;

set local role anon;
do $$ begin
  assert not exists (select 1 from public.user_profiles where user_id = (select me from closure_ids)), 'visitante viu perfil desativado';
  assert exists (select 1 from public.user_profiles where user_id = (select friend from closure_ids)), 'visitante deixou de ver perfil ativo';
end $$;

set local role authenticated;
do $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select stranger from closure_ids), 'role', 'authenticated')::text, true);
  assert not exists (select 1 from public.user_profiles where user_id = (select me from closure_ids)), 'desconhecido viu perfil desativado';
  perform set_config('request.jwt.claims', json_build_object('sub', (select friend from closure_ids), 'role', 'authenticated')::text, true);
  assert exists (select 1 from public.user_profiles where user_id = (select me from closure_ids)), 'quem tem pedido perdeu o nome';
  perform set_config('request.jwt.claims', json_build_object('sub', (select me from closure_ids), 'role', 'authenticated')::text, true);
  assert exists (select 1 from public.user_profiles where user_id = (select me from closure_ids)), 'a propria pessoa nao se ve';
end $$;
reset role;

do $$
declare
  v_me uuid := (select me from closure_ids);
  v_meta jsonb;
begin
  perform public.reactivate_my_account();
  assert not (select hidden from public.user_profiles where user_id = v_me), 'continuou escondido';
  perform public.delete_my_account('excluir minha conta');
  select metadata into v_meta from public.orders where id = (select order_id from closure_ids);
  assert v_meta ->> 'clientName' = 'Conta excluída' and not v_meta ? 'locationDetails', 'pedido com dado pessoal: ' || v_meta;
  assert v_meta ->> 'serviceTitle' = 'Pintura', 'historico perdido';
end;
$$;

select 'PASS 106 account closure privacy' as result;
rollback;
