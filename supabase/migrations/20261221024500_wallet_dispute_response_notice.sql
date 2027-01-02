begin;

create function private.announce_wallet_dispute_response()
returns trigger
language plpgsql security definer
set search_path = pg_catalog
as $$
declare
  v_event_key text := 'order_dispute_response:' || new.id || ':' || new.client_id;
  v_target text := 'pedidos.html?order=' || new.order_id || '&view=details';
begin
  insert into public.notifications (
    user_id, actor_id, type, category, event_key, title, body,
    target_url, action_label, order_id, conversation_id, data
  ) values (
    new.client_id, new.professional_id, 'order_dispute_response', 'orders', v_event_key,
    'Contestação respondida', 'O profissional respondeu. O pagamento continua retido durante a análise.',
    v_target, 'Ver resposta', new.order_id, new.conversation_id,
    jsonb_build_object(
      'eventType', 'dispute_responded', 'eventCategory', 'DISPUTES',
      'eventId', v_event_key, 'eventKey', v_event_key, 'disputeId', new.id,
      'targetUrl', v_target, 'actionLabel', 'Ver resposta'
    )
  ) on conflict (user_id, event_key) where event_key is not null and event_key <> '' do nothing;

  return new;
end;
$$;

revoke all on function private.announce_wallet_dispute_response() from public, anon, authenticated, service_role;

-- The conclusion sandbox uses responded and already produces its own notice.
create trigger trg_wallet_dispute_response_notice
after update of professional_response on public.payment_disputes
for each row
when (
  old.status in ('open', 'responded', 'under_review')
  and new.status = 'under_review'
  and nullif(btrim(old.professional_response), '') is null
  and nullif(btrim(new.professional_response), '') is not null
)
execute function private.announce_wallet_dispute_response();

commit;
