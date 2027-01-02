begin;

-- The wallet workflow can receive a response before projecting the active contest into ORD.
create or replace function private.enforce_order_payment_authority()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if new.status = 'in_progress' and old.status <> 'disputed' and not exists (
    select 1 from public.payments p where p.order_id = new.id and p.status = 'held'
  ) then
    raise exception using errcode = '23514', message = 'DOKE_ORDER_PAYMENT_REQUIRED';
  end if;
  if new.status = 'cancelled' and exists (
    select 1 from public.payments p where p.order_id = new.id and p.status = 'held'
  ) then
    raise exception using errcode = '23514', message = 'DOKE_ORDER_PAYMENT_HELD';
  end if;
  if old.status = 'in_progress' and new.status = 'completed' and not exists (
    select 1 from public.order_completions c where c.order_id = new.id and c.status = 'approved'
  ) then
    raise exception using errcode = '23514', message = 'DOKE_ORDER_APPROVAL_REQUIRED';
  end if;
  if old.status = 'in_progress' and new.status = 'disputed' and not exists (
    select 1 from public.payment_disputes d where d.order_id = new.id and d.status in ('open', 'responded', 'under_review')
  ) then
    raise exception using errcode = '23514', message = 'DOKE_ORDER_DISPUTE_REQUIRED';
  end if;
  return new;
end;
$$;

-- Keep the existing ledger and audit implementation behind a single public command.
alter function public.resolve_wallet_dispute_internal(uuid, text, text, text) set schema private;
alter function private.resolve_wallet_dispute_internal(uuid, text, text, text) rename to settle_wallet_dispute;
revoke all on function private.settle_wallet_dispute(uuid, text, text, text)
  from public, anon, authenticated, service_role;

create function public.resolve_wallet_dispute_internal(
  p_actor_id uuid,
  p_dispute_external_id text,
  p_resolution text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_dispute public.payment_disputes;
  v_order public.orders;
  v_payment public.payments;
  v_transaction public.transactions;
  v_receivable public.wallet_receivables;
  v_wallet public.wallets;
  v_resolution text := lower(trim(coalesce(p_resolution, '')));
  v_refund boolean;
  v_expected_status text;
  v_result jsonb;
  v_previous_role text := current_setting('request.jwt.claim.role', true);
  v_previous_sub text := current_setting('request.jwt.claim.sub', true);
  v_previous_actor_role text := current_setting('doke.order_actor_role', true);
  v_previous_action text := current_setting('doke.order_transition_action', true);
  v_previous_note text := current_setting('doke.order_transition_note', true);
begin
  perform private.require_active_financial_actor(p_actor_id, array['support', 'admin']::text[]);
  if v_resolution not in ('cliente', 'client', 'refund', 'refunded', 'profissional', 'professional', 'release', 'released') then
    raise exception using errcode = '22023', message = 'DOKE_DISPUTE_RESOLUTION_INVALID';
  end if;
  v_refund := v_resolution in ('cliente', 'client', 'refund', 'refunded');

  select d.* into v_dispute from public.payment_disputes d
    where d.id::text = p_dispute_external_id or d.external_id = p_dispute_external_id
    order by (d.id::text = p_dispute_external_id) desc limit 1;
  if v_dispute.id is null then
    raise exception using errcode = '23503', message = 'DOKE_DISPUTE_NOT_FOUND';
  end if;

  -- Order first, as in completion and client withdrawal, then the contest and ledger.
  select * into v_order from public.orders where id = v_dispute.order_id for update;
  select * into v_dispute from public.payment_disputes where id = v_dispute.id for update;
  if v_order.id is null or v_dispute.order_id is distinct from v_order.id
      or v_dispute.client_id is distinct from v_order.client_id
      or v_dispute.professional_id is distinct from v_order.professional_id then
    raise exception using errcode = '23503', message = 'DOKE_DISPUTE_ORDER_MISMATCH';
  end if;
  if exists (select 1 from public.payment_disputes d where d.external_id = v_dispute.id::text and d.id <> v_dispute.id) then
    raise exception using errcode = '23514', message = 'DOKE_DISPUTE_IDENTITY_CONFLICT';
  end if;

  -- A retry returns the original decision, even if the requested decision changed.
  -- Previously settled disputes can repair a still-disputed order on an authorized retry.
  if v_dispute.status in ('released', 'refunded', 'cancelled') then
    if v_dispute.status = 'cancelled' or v_order.status <> 'disputed' then
      return private.settle_wallet_dispute(p_actor_id, v_dispute.id::text, v_resolution, p_reason);
    end if;
    v_refund := v_dispute.status = 'refunded';
  elsif v_dispute.status not in ('open', 'responded', 'under_review')
      or v_order.status not in ('in_progress', 'disputed') then
    raise exception using errcode = '23514', message = 'DOKE_DISPUTE_ORDER_STATE_INVALID';
  end if;

  select * into v_payment from public.payments where id = v_dispute.payment_id for update;
  select * into v_transaction from public.transactions where id = v_dispute.transaction_id for update;
  select * into v_receivable from public.wallet_receivables where transaction_id = v_transaction.id for update;
  select * into v_wallet from public.wallets where user_id = v_order.professional_id for update;
  if v_payment.order_id is distinct from v_order.id
      or v_payment.client_id is distinct from v_order.client_id
      or v_payment.professional_id is distinct from v_order.professional_id
      or v_transaction.order_id is distinct from v_order.id
      or v_transaction.payment_id is distinct from v_payment.id
      or v_transaction.wallet_user_id is distinct from v_order.professional_id
      or v_receivable.transaction_id is null or v_wallet.user_id is null then
    raise exception using errcode = '23503', message = 'DOKE_DISPUTE_FINANCIAL_STATE_NOT_FOUND';
  end if;
  if exists (select 1 from public.payments p where p.order_id = v_order.id
      and p.id <> v_payment.id and p.status in ('processing', 'held'))
      or exists (select 1 from public.payment_disputes d where d.order_id = v_order.id
        and d.id <> v_dispute.id and d.status in ('open', 'responded', 'under_review')) then
    raise exception using errcode = '23514', message = 'DOKE_DISPUTE_ORDER_HAS_OTHER_PENDING_FUNDS';
  end if;

  if v_dispute.status in ('released', 'refunded') then
    if v_payment.status <> v_dispute.status or v_payment.escrow_status <> v_dispute.status
        or v_transaction.status <> (case when v_refund then 'refunded' else 'available' end)
        or v_receivable.status <> (case when v_refund then 'refunded' else 'available' end) then
      raise exception using errcode = '23514', message = 'DOKE_DISPUTE_FINANCIAL_STATE_CONFLICT';
    end if;
  elsif v_payment.status <> 'held' or v_payment.escrow_status <> 'held'
      or v_transaction.status not in ('held', 'pending') or v_receivable.status <> 'blocked'
      or v_wallet.pending_cents < v_transaction.net_amount_cents then
    raise exception using errcode = '23514', message = 'DOKE_DISPUTE_FINANCIAL_STATE_CONFLICT';
  end if;

  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claim.sub', p_actor_id::text, true);
  if v_order.status = 'in_progress' then
    perform public.transition_order_status(v_order.id, 'in_progress', 'disputed', 'resolve_dispute', null);
  end if;

  v_result := private.settle_wallet_dispute(p_actor_id, v_dispute.id::text, v_resolution, p_reason);
  v_expected_status := case when v_refund then 'cancelled' else 'completed' end;
  if not v_refund then
    update public.order_completions set status = 'approved', approved_at = coalesce(approved_at, v_dispute.resolved_at, now())
    where order_id = v_order.id and status <> 'approved';
  end if;
  perform public.transition_order_status(v_order.id, 'disputed', v_expected_status, 'resolve_dispute', null);

  update public.orders set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
    'status', v_expected_status, 'statusLabel', case when v_refund then 'Reembolsado' else 'Concluído' end,
    'disputeId', coalesce(v_dispute.external_id, v_dispute.id::text),
    'disputeStatus', v_result #>> '{dispute,status}', 'disputeResolution', v_result #>> '{dispute,resolution}',
    'completionBlockedByDispute', false, 'completionStatus', case when v_refund then 'cancelled' else 'confirmed' end,
    'paymentStatus', v_result #>> '{payment,status}', 'escrowStatus', v_result #>> '{payment,escrow_status}'
  ) where id = v_order.id;

  perform set_config('request.jwt.claim.role', coalesce(v_previous_role, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(v_previous_sub, ''), true);
  perform set_config('doke.order_actor_role', coalesce(v_previous_actor_role, ''), true);
  perform set_config('doke.order_transition_action', coalesce(v_previous_action, ''), true);
  perform set_config('doke.order_transition_note', coalesce(v_previous_note, ''), true);
  return v_result;
end;
$$;

revoke all on function public.resolve_wallet_dispute_internal(uuid, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.resolve_wallet_dispute_internal(uuid, text, text, text) to service_role;

commit;
