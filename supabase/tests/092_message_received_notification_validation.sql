-- Run with the message notification migration installed in a disposable database.
begin;

do $test$
declare
  buyer uuid := gen_random_uuid();
  provider uuid := gen_random_uuid();
  conversation uuid;
  service_id uuid := gen_random_uuid();
  version_id uuid := gen_random_uuid();
  order_id uuid;
  quote_conversation uuid;
  summary constant text := 'Proposta enviada: R$ 125,00 (À vista)';
  message uuid := gen_random_uuid();
  other_message uuid := gen_random_uuid();
  event text := 'message_received:' || message || ':' || provider;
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

  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', buyer::text, true);
  set local role authenticated;
  insert into public.messages(id, conversation_id, sender_id, body)
  values (message, conversation, buyer, 'Texto privado da conversa');

  if exists (select 1 from public.notifications where event_key = event) then
    raise exception 'Sender can read the recipient notice';
  end if;
  reset role;

  if (select count(*) from public.notifications where event_key = event) <> 1
     or not exists (
       select 1 from public.notifications n where n.event_key = event
         and n.user_id = provider and n.actor_id = buyer and n.conversation_id = conversation
         and n.type = 'message_received' and n.category = 'messages' and n.read_at is null
         and n.target_url = 'mensagens.html?conversation=' || conversation
         and n.data->>'messageId' = message::text
         and n.body not like '%Texto privado%'
     ) then
    raise exception 'Persisted message did not produce exactly one notice for the other participant';
  end if;

  perform set_config('request.jwt.claim.sub', provider::text, true);
  set local role authenticated;
  if not exists (select 1 from public.notifications where event_key = event) then
    raise exception 'Recipient cannot see the notice';
  end if;
  reset role;

  update public.messages set status = 'read' where id = message;
  insert into public.messages(id, conversation_id, sender_id, body, message_type)
  values (other_message, conversation, buyer, 'Proposta sintética', 'proposal');
  if (select count(*) from public.notifications where conversation_id = conversation and type = 'message_received') <> 1 then
    raise exception 'Read status or a proposal generated an extra message notice';
  end if;

  insert into public.services(id, professional_id, title, slug, description, price_mode, price_cents, currency, status, moderation_status)
  values (service_id, provider, 'Serviço de teste', service_id::text, 'Serviço sintético de validação local', 'fixed', 12500, 'BRL', 'published', 'published');
  insert into public.service_versions(id, service_id, professional_id, version_number, source, change_class,
    review_status, snapshot, change_summary, risk_flags, classification_reasons, visibility_action)
  values (version_id, service_id, provider, 1, 'create', 'critical', 'approved', '{"title":"Serviço de teste"}',
    '{}', '[]', '[]', 'not_public_until_approved');
  perform set_config('doke.service_moderation_apply', 'on', true);
  update public.services set approved_version_id = version_id, status = 'published', moderation_status = 'published' where id = service_id;
  perform set_config('doke.service_moderation_apply', 'off', true);
  perform set_config('request.jwt.claim.sub', buyer::text, true);
  set local role authenticated;
  select o.id into order_id from public.create_order_command(service_id::text, 'Pedido de teste') o;
  perform set_config('request.jwt.claim.sub', provider::text, true);
  perform public.transition_order_status(order_id, 'requested', 'accepted', 'accept', null);
  perform public.submit_order_quote_command(order_id, 'accepted', 12500, 'BRL', summary, null);
  reset role;

  insert into public.conversations(client_id, professional_id, status, order_id)
  values (buyer, provider, 'active', order_id) returning id into quote_conversation;
  insert into public.messages(conversation_id, sender_id, body)
  values (quote_conversation, provider, summary);

  if exists (select 1 from public.notifications n where n.conversation_id = quote_conversation and n.type = 'message_received') then
    raise exception 'The canonical quote summary generated a generic message notice';
  end if;
  insert into public.messages(conversation_id, sender_id, body)
  values (quote_conversation, provider, 'Mensagem comum depois da proposta');
  if (select count(*) from public.notifications n where n.conversation_id = quote_conversation and n.type = 'message_received') <> 1 then
    raise exception 'A regular message from the quoted order did not notify the client';
  end if;
end;
$test$;

rollback;
