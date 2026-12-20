-- Produce the recipient's notice as part of a persisted conversation message.
begin;

create function private.notify_conversation_message_received()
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
revoke all on function private.notify_conversation_message_received() from public, anon, authenticated, service_role;

create trigger notify_conversation_message_received
after insert on public.messages
for each row
when (new.status = 'sent' and new.message_type = 'text')
execute function private.notify_conversation_message_received();

commit;
