-- Staging or a disposable database, with the migration installed. Rolls everything back.
begin;

do $test$
declare
  buyer uuid := gen_random_uuid();
  provider uuid := gen_random_uuid();
  conversation uuid;
  first_message uuid := gen_random_uuid();
  second_message uuid := gen_random_uuid();
  total integer;
  unread integer;
begin
  insert into auth.users(id, email, created_at, updated_at) values
    (buyer, buyer || '@example.invalid', now(), now()),
    (provider, provider || '@example.invalid', now(), now());
  insert into public.users(id, email, role, status) values
    (buyer, buyer || '@example.invalid', 'client', 'active'),
    (provider, provider || '@example.invalid', 'professional', 'active')
  on conflict (id) do update set role = excluded.role, status = excluded.status;
  insert into public.conversations(client_id, professional_id, status)
  values (buyer, provider, 'active') returning id into conversation;

  insert into public.messages(id, conversation_id, sender_id, body)
  values (first_message, conversation, buyer, 'Primeira');
  insert into public.messages(id, conversation_id, sender_id, body)
  values (second_message, conversation, buyer, 'Segunda');

  select count(*), count(*) filter (where read_at is null) into total, unread
    from public.notifications where user_id = provider and conversation_id = conversation;
  if total <> 1 or unread <> 1 then raise exception 'two messages made % notices', total; end if;
  if not exists (select 1 from public.notifications where user_id = provider
                  and conversation_id = conversation and data->>'messageId' = second_message::text) then
    raise exception 'the notice does not point to the newest message';
  end if;

  -- O outro lado tem o seu próprio aviso.
  insert into public.messages(conversation_id, sender_id, body) values (conversation, provider, 'Resposta');
  if (select count(*) from public.notifications where user_id = buyer and conversation_id = conversation) <> 1 then
    raise exception 'the reply did not notify the buyer';
  end if;

  -- Depois de lido, uma mensagem nova avisa de novo.
  update public.notifications set read_at = now() where user_id = provider and conversation_id = conversation;
  insert into public.messages(conversation_id, sender_id, body) values (conversation, buyer, 'Terceira');
  select count(*), count(*) filter (where read_at is null) into total, unread
    from public.notifications where user_id = provider and conversation_id = conversation;
  if total <> 2 or unread <> 1 then raise exception 'after reading: % notices, % unread', total, unread; end if;
end;
$test$;

rollback;
