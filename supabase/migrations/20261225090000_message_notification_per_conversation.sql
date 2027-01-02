-- Um aviso de "Nova mensagem" por conversa enquanto não for lido, em vez de um por mensagem.
-- Só a função do gatilho muda; permissões e gatilho continuam os de 20261220191446.
-- Reversão: recriar a função como está em 20261220191446_message_received_notification.sql.
begin;

create or replace function private.notify_conversation_message_received()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_recipient uuid;
  v_order uuid;
  v_provider uuid;
  v_event_key text;
  v_target text;
begin
  select case
           when new.sender_id = c.client_id then c.professional_id
           when new.sender_id = c.professional_id then c.client_id
         end, c.order_id, c.professional_id
    into v_recipient, v_order, v_provider
    from public.conversations c where c.id = new.conversation_id;

  if v_recipient is null or v_recipient = new.sender_id then return new; end if;

  -- The chat summary repeats the latest quote description; its order event owns the notice.
  if v_order is not null and new.sender_id = v_provider and new.body = (
    select b.description from public.budgets b
     where b.order_id = v_order and b.professional_id = v_provider and b.status = 'sent'
     order by b.created_at desc, b.id desc limit 1
  ) then return new; end if;

  v_event_key := 'message_received:' || new.id || ':' || v_recipient;
  v_target := 'mensagens.html?conversation=' || new.conversation_id;

  -- A conversa que já tem um aviso não lido só o traz para o topo, com a mensagem mais nova.
  update public.notifications n
     set created_at = now(), updated_at = now(),
         data = n.data || jsonb_build_object('messageId', new.id)
   where n.user_id = v_recipient and n.conversation_id = new.conversation_id
     and n.type = 'message_received' and n.read_at is null and n.dismissed_at is null;
  if found then return new; end if;

  insert into public.notifications (
    user_id, actor_id, type, category, title, body, event_key, target_url,
    action_label, order_id, conversation_id, data
  ) values (
    v_recipient, new.sender_id, 'message_received', 'messages', 'Nova mensagem',
    'Você recebeu uma mensagem na conversa.', v_event_key, v_target,
    'Abrir conversa', v_order, new.conversation_id,
    jsonb_build_object(
      'actorId', new.sender_id, 'category', 'messages', 'orderId', v_order,
      'conversationId', new.conversation_id, 'messageId', new.id,
      'eventId', v_event_key, 'eventKey', v_event_key,
      'eventType', 'message_received', 'eventCategory', 'MESSAGES',
      'targetUrl', v_target, 'actionLabel', 'Abrir conversa'
    )
  ) on conflict (user_id, event_key) where event_key is not null and event_key <> '' do nothing;

  return new;
end;
$$;

-- Os repetidos que já existem: fica não lido só o mais novo de cada conversa.
update public.notifications n
   set read_at = now(), updated_at = now()
 where n.type = 'message_received' and n.read_at is null and n.dismissed_at is null
   and exists (
     select 1 from public.notifications m
      where m.user_id = n.user_id and m.conversation_id = n.conversation_id
        and m.type = n.type and m.read_at is null and m.dismissed_at is null
        and (m.created_at, m.id) > (n.created_at, n.id)
   );

commit;
