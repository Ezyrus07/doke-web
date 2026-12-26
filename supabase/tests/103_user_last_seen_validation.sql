-- "Visto por último": só os participantes leem, ninguém grava pelos outros. Desfaz tudo.
begin;

do $test$
declare
  buyer uuid := gen_random_uuid();
  provider uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  conversation uuid;
begin
  insert into auth.users(id, email, created_at, updated_at) values
    (buyer, buyer || '@example.invalid', now(), now()),
    (provider, provider || '@example.invalid', now(), now()),
    (outsider, outsider || '@example.invalid', now(), now());
  insert into public.users(id, email, role, status) values
    (buyer, buyer || '@example.invalid', 'client', 'active'),
    (provider, provider || '@example.invalid', 'professional', 'active'),
    (outsider, outsider || '@example.invalid', 'client', 'active')
  on conflict (id) do update set role = excluded.role, status = excluded.status;
  insert into public.conversations(client_id, professional_id, status)
  values (buyer, provider, 'active') returning id into conversation;

  perform set_config('request.jwt.claims', json_build_object('sub', provider, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.touch_last_seen();
  if public.peer_last_seen(conversation) is not null then raise exception 'leu o proprio horario como se fosse o do outro'; end if;
  begin
    insert into public.user_last_seen(user_id) values (buyer);
    raise exception 'gravou direto na tabela';
  exception when insufficient_privilege then null;
  end;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if public.peer_last_seen(conversation) is distinct from now() then raise exception 'participante nao leu'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', outsider, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if public.peer_last_seen(conversation) is not null then raise exception 'pessoa de fora leu'; end if;
  reset role;

  if has_function_privilege('anon', 'public.peer_last_seen(uuid)', 'execute')
     or has_function_privilege('anon', 'public.touch_last_seen()', 'execute') then
    raise exception 'visitante executa as funcoes';
  end if;
end;
$test$;

rollback;
