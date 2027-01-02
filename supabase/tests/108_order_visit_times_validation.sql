-- Combinar dia e hora: quem pode, quando pode e o que cada um enxerga. Tudo é desfeito no fim.
begin;

create temporary table visit_ids (client uuid, pro uuid, stranger uuid, order_id uuid);
grant select on visit_ids to anon, authenticated;

do $$
declare
  v_ids uuid[] := array[gen_random_uuid(), gen_random_uuid()];
  v_order uuid := gen_random_uuid();
  v_id uuid;
begin
  foreach v_id in array v_ids loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, last_sign_in_at)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', 'visit-' || replace(v_id::text, '-', '') || '@conta.invalid', 'x', '{}', '{"name":"Teste"}', now(), now(), now());
    perform private.materialize_auth_account(v_id);
  end loop;
  set local session_replication_role = replica;
  insert into public.orders (id, client_id, professional_id, title, status, service_id, service_version_id, service_snapshot, metadata)
  select v_order, v_ids[1], s.professional_id, 'Teste', 'in_progress', s.id, s.approved_version_id, '{}'::jsonb, '{}'::jsonb
  from public.services s where s.approved_version_id is not null limit 1;
  set local session_replication_role = origin;
  insert into visit_ids select v_ids[1], professional_id, v_ids[2], v_order from public.orders where id = v_order;
end;
$$;

create function pg_temp.as_user(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true); $$;

create function pg_temp.fails(p_sql text, p_message text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'deveria falhar: %', p_sql;
exception when others then
  if sqlerrm not like '%' || p_message || '%' then raise; end if;
end;
$$;

set local role authenticated;
do $$
declare
  v visit_ids;
  v_when timestamptz := date_trunc('minute', now()) + interval '2 days';
  v_call text;
begin
  select * into v from visit_ids;
  v_call := format('select public.propose_order_visit(%L, %L)', v.order_id, v_when);
  perform pg_temp.as_user(v.stranger);
  perform pg_temp.fails(v_call, 'DOKE_VISIT_FORBIDDEN');
  perform pg_temp.as_user(v.client);
  perform pg_temp.fails(format('select public.propose_order_visit(%L, %L)', v.order_id, now() - interval '1 hour'), 'DOKE_VISIT_TIME_INVALID');
  perform public.propose_order_visit(v.order_id, v_when);
  perform pg_temp.fails(format('select public.accept_order_visit(%L, %L)', v.order_id, v_when), 'DOKE_VISIT_CHANGED');
  perform pg_temp.fails(format('update public.order_visit_times set accepted_at = now() where order_id = %L', v.order_id), 'permission denied');
  perform pg_temp.as_user(v.stranger);
  assert not exists (select 1 from public.order_visit_times where order_id = v.order_id), 'estranho viu o horario';
  perform pg_temp.as_user(v.pro);
  perform pg_temp.fails(format('select public.accept_order_visit(%L, %L)', v.order_id, v_when + interval '1 hour'), 'DOKE_VISIT_CHANGED');
  perform public.accept_order_visit(v.order_id, v_when);
  assert (select accepted_at is not null from public.order_visit_times where order_id = v.order_id), 'nao aceitou';
  perform public.propose_order_visit(v.order_id, v_when + interval '1 day');
  assert (select accepted_at is null and proposed_by = v.pro from public.order_visit_times where order_id = v.order_id), 'outra sugestao manteve o aceite';
end;
$$;
reset role;

set local session_replication_role = replica;
update public.orders set status = 'completed' where id = (select order_id from visit_ids);
set local session_replication_role = origin;
set local role authenticated;
do $$
declare v visit_ids;
begin
  select * into v from visit_ids;
  perform pg_temp.as_user(v.client);
  perform pg_temp.fails(format('select public.propose_order_visit(%L, %L)', v.order_id, now() + interval '1 day'), 'DOKE_VISIT_ORDER_NOT_OPEN');
end;
$$;
reset role;

select 'ok' as resultado;
rollback;
