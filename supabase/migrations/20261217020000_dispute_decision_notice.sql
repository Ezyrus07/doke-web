begin;

-- Tells both sides of the order what support/admin decided: one message in the
-- conversation and one notification each. A contest withdrawn by the client is
-- not a Kontrat decision and stays silent.
-- Rollback: drop trigger trg_payment_disputes_decision_notice on public.payment_disputes;
--           drop function private.announce_dispute_decision();
create function private.announce_dispute_decision()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_conversation_id uuid;
  v_text text;
  v_recipient uuid;
begin
  if not exists (select 1 from public.users u
      where u.id = new.resolved_by and u.role in ('support', 'admin')) then
    return new;
  end if;

  v_text := case when new.status = 'refunded'
    then 'Decisão da Kontrat: o pagamento foi devolvido ao cliente e o pedido foi encerrado.'
    else 'Decisão da Kontrat: o pagamento foi liberado ao profissional e o pedido foi concluído.'
  end;

  select c.id into v_conversation_id from public.conversations c
  where c.order_id = new.order_id order by c.created_at desc limit 1;

  if v_conversation_id is not null then
    insert into public.messages (conversation_id, sender_id, body, status, message_type, metadata, created_at)
    values (v_conversation_id, new.resolved_by, v_text, 'sent', 'dispute_decision',
      jsonb_build_object('disputeId', new.id, 'resolution', new.resolution), now());
    update public.conversations set last_message_at = now(), updated_at = now()
    where id = v_conversation_id;
  end if;

  -- Written here because create_transaction_notification only accepts an order
  -- participant as the author, and the author of a decision is the operator.
  foreach v_recipient in array array[new.client_id, new.professional_id] loop
    insert into public.notifications (external_id, user_id, actor_id, type, category, event_key,
      title, body, target_url, action_label, order_id, conversation_id, data, created_at, updated_at)
    values ('notif_' || replace(gen_random_uuid()::text, '-', ''), v_recipient, new.resolved_by,
      'dispute_resolved', 'payments', 'dispute_resolved:' || new.id::text || ':' || v_recipient::text,
      'Contestação encerrada', v_text, 'mensagens.html?order=' || new.order_id::text, 'Ver conversa',
      new.order_id, v_conversation_id, jsonb_build_object('sandbox', true), now(), now());
  end loop;

  return new;
end;
$$;

revoke all on function private.announce_dispute_decision() from public, anon, authenticated, service_role;

create trigger trg_payment_disputes_decision_notice
after update of status on public.payment_disputes
for each row
when (old.status in ('open', 'responded', 'under_review') and new.status in ('released', 'refunded'))
execute function private.announce_dispute_decision();

commit;
