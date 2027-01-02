-- Staging or a disposable database, with the migration installed. Rolls everything back.
begin;

do $test$
declare
  buyer uuid := gen_random_uuid();
  provider uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  conversation uuid;
  forged uuid := gen_random_uuid();
  saved public.messages;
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

  -- Participante tentando forjar data, estado e leitura.
  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.messages(id, conversation_id, sender_id, body, status, created_at, read_at)
  values (forged, conversation, buyer, 'Forjada', 'read', '2020-01-01', '2020-01-02');
  reset role;

  select * into saved from public.messages where id = forged;
  if saved.created_at <> now() or saved.status <> 'sent' or saved.read_at is not null then
    raise exception 'forged stamp kept: % % %', saved.created_at, saved.status, saved.read_at;
  end if;
  if not exists (select 1 from public.notifications where user_id = provider and conversation_id = conversation) then
    raise exception 'the other side was not notified';
  end if;

  -- Quem não participa não grava.
  perform set_config('request.jwt.claims', json_build_object('sub', outsider, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    insert into public.messages(conversation_id, sender_id, body) values (conversation, outsider, 'Intruso');
    raise exception 'an outsider wrote in the conversation';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- O servidor continua podendo gravar a data que precisar.
  insert into public.messages(conversation_id, sender_id, body, created_at)
  values (conversation, provider, 'Do servidor', '2020-01-01') returning * into saved;
  if saved.created_at <> '2020-01-01'::timestamptz then raise exception 'server stamp was changed'; end if;
end;
$test$;

rollback;
