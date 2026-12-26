begin;

alter function public.open_wallet_dispute(text, text, text, text, text, text, text, jsonb)
  set schema private;
revoke all on function private.open_wallet_dispute(text, text, text, text, text, text, text, jsonb)
  from public, anon, authenticated, service_role;

create function public.open_wallet_dispute(
  p_external_id text,
  p_event_key text,
  p_order_external_id text,
  p_payment_external_id text,
  p_transaction_external_id text,
  p_reason text,
  p_reason_code text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql security definer set search_path = pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
  v_result jsonb;
begin
  perform private.require_active_financial_actor(v_actor, array['client']::text[]);

  -- Lock the order first, in the same order as completion and administrative settlement.
  select o.* into v_order
    from public.orders o
   where o.id::text = p_order_external_id or o.external_id = p_order_external_id
   order by (o.id::text = p_order_external_id) desc
   limit 1 for update;

  if v_order.id is null or v_order.client_id is distinct from v_actor then
    raise exception using errcode = '42501', message = 'DOKE_DISPUTE_CLIENT_REQUIRED';
  end if;

  if v_order.status not in ('in_progress', 'disputed') then
    raise exception using errcode = '23514', message = 'DOKE_DISPUTE_ORDER_STATE_INVALID';
  end if;

  perform 1 from public.payments p
   where p.order_id = v_order.id
     and p.client_id = v_actor
     and (p.id::text = p_payment_external_id or p.external_id = p_payment_external_id)
     and p.status = 'held' and p.escrow_status = 'held'
   for update;
  if not found then
    raise exception using errcode = '23514', message = 'DOKE_DISPUTE_ESCROW_NOT_FOUND';
  end if;

  v_result := private.open_wallet_dispute(
    p_external_id, p_event_key, v_order.id::text, p_payment_external_id,
    p_transaction_external_id, p_reason, p_reason_code, p_metadata
  );

  if v_order.status = 'in_progress' then
    perform public.transition_order_status(
      v_order.id, 'in_progress', 'disputed', 'open_dispute', p_reason
    );
  end if;

  return v_result;
end;
$$;

revoke all on function public.open_wallet_dispute(text, text, text, text, text, text, text, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.open_wallet_dispute(text, text, text, text, text, text, text, jsonb)
  to service_role;

commit;
