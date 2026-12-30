-- Staging or a disposable database, with the migration installed. Rolls everything back.
begin;

do $test$
declare
  buyer uuid := gen_random_uuid();
  provider uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  job uuid;
  conversation uuid;
  state text;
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
  insert into public.orders(client_id, professional_id, title, status)
  values (buyer, provider, 'Trava de conversa', 'quoted') returning id into job;
  insert into public.conversations(order_id, client_id, professional_id, status)
  values (job, buyer, provider, 'active') returning id into conversation;

  -- Pedido aberto: quem participa escreve.
  perform set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.messages(conversation_id, sender_id, body) values (conversation, buyer, 'Pode ser sábado?');
  reset role;

  -- Quem não participa continua sem gravar.
  perform set_config('request.jwt.claims', json_build_object('sub', outsider, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    insert into public.messages(conversation_id, sender_id, body) values (conversation, outsider, 'Intruso');
    raise exception 'an outsider wrote in the conversation';
  exception when insufficient_privilege then null;
  end;
  reset role;

  foreach state in array array['draft', 'requested', 'cancelled'] loop
    update public.orders set status = state where id = job;
    perform set_config('request.jwt.claims', json_build_object('sub', provider, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin
      insert into public.messages(conversation_id, sender_id, body) values (conversation, provider, 'Depois de fechado');
      raise exception 'a message was accepted on a % order', state;
    exception when insufficient_privilege then null;
    end;
    reset role;
  end loop;

  -- Os avisos do próprio servidor continuam chegando num pedido cancelado.
  insert into public.messages(conversation_id, sender_id, body) values (conversation, provider, 'Do servidor');
end;
$test$;

rollback;
