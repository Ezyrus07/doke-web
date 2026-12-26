-- Staging only. The client picks how the test payment is recorded: Pix or credit card.
-- No card data exists. The server accepts only these two values; an older page sends none and stays Pix.
-- Only the method changes in both functions. Grants stay as before: only the dispatcher calls them.

create or replace function private.finance_sandbox_pay_quote(
  p_actor_id uuid,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_order_ref text := btrim(coalesce(p_payload ->> 'orderId', ''));
  v_order public.orders%rowtype;
  v_budget public.budgets%rowtype;
  v_payment public.payments%rowtype;
  v_conversation_ref text;
  v_event_key text;
  v_payment_ref text;
  v_now timestamptz := now();
  v_method text := lower(btrim(coalesce(p_payload ->> 'method', 'pix')));
begin
  -- Also asserts that this is the staging project and that the account is active.
  perform private.finance_sandbox_set_actor(p_actor_id);

  if v_method not in ('pix', 'credit_card') then
    raise exception using errcode = '22023', message = 'DOKE_FINANCE_SANDBOX_PAYLOAD_INVALID';
  end if;

  if v_order_ref = '' then
    raise exception using errcode = '22023', message = 'DOKE_FINANCE_SANDBOX_ORDER_REQUIRED';
  end if;

  select order_row.* into v_order
  from public.orders order_row
  where order_row.id::text = v_order_ref or order_row.external_id = v_order_ref
  limit 1
  for update;

  if v_order.id is null then
    raise exception using errcode = 'P0002', message = 'DOKE_FINANCE_SANDBOX_ORDER_NOT_FOUND';
  end if;
  if p_actor_id <> v_order.client_id then
    raise exception using errcode = '42501', message = 'DOKE_FINANCE_SANDBOX_CLIENT_REQUIRED';
  end if;

  select budget_row.* into v_budget
  from public.budgets budget_row
  where budget_row.order_id = v_order.id
    and budget_row.professional_id = v_order.professional_id
  order by budget_row.created_at desc
  limit 1
  for update;

  if v_budget.id is null then
    raise exception using errcode = 'P0002', message = 'DOKE_FINANCE_SANDBOX_QUOTE_NOT_FOUND';
  end if;

  v_event_key := 'sandbox_quote:' || v_budget.id::text;

  -- A repeated click or retry returns the payment already made.
  select payment_row.* into v_payment
  from public.payments payment_row
  where payment_row.event_key = v_event_key
    and payment_row.order_id = v_order.id;

  if v_payment.id is not null then
    return jsonb_build_object(
      'updated', false,
      'action', 'pay_quote',
      'order', to_jsonb(v_order),
      'payment', to_jsonb(v_payment),
      'sandbox', true,
      'authority', 'staging_sandbox'
    );
  end if;

  if v_order.status <> 'quoted' or v_budget.status <> 'sent' then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_QUOTE_NOT_PAYABLE';
  end if;
  if v_budget.valid_until is not null and v_budget.valid_until <= v_now then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_QUOTE_EXPIRED';
  end if;
  if coalesce(v_budget.amount_cents, 0) <= 0 or v_budget.currency <> 'BRL' then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_AMOUNT_INVALID';
  end if;

  if coalesce(p_payload ->> 'expectedAmountCents', '') <> v_budget.amount_cents::text then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_QUOTE_CHANGED';
  end if;

  select coalesce(conversation_row.external_id, conversation_row.id::text) into v_conversation_ref
  from public.conversations conversation_row
  where conversation_row.order_id = v_order.id
  order by conversation_row.created_at desc
  limit 1;

  v_payment_ref := 'sandbox_payment_' || replace(v_budget.id::text, '-', '');

  v_payment := public.record_order_payment(
    p_external_id := v_payment_ref,
    p_event_key := v_event_key,
    p_order_external_id := v_order.id::text,
    p_conversation_external_id := v_conversation_ref,
    p_message_external_id := null,
    p_gross_amount_cents := v_budget.amount_cents,
    p_charged_amount_cents := v_budget.amount_cents,
    p_discount_amount_cents := 0,
    p_method := 'sandbox_' || v_method,
    p_status := 'held',
    p_metadata := jsonb_build_object(
      'authority', 'staging_sandbox',
      'sandbox', true,
      'actorId', p_actor_id,
      'budgetId', v_budget.id
    )
  );

  perform public.register_order_receivable(
    p_external_id := 'sandbox_wallet_tx_' || replace(v_budget.id::text, '-', ''),
    p_event_key := 'sandbox_receivable:' || v_event_key,
    p_payment_external_id := v_payment.id::text,
    p_order_external_id := v_order.id::text,
    p_conversation_external_id := v_conversation_ref,
    p_message_external_id := null,
    p_metadata := jsonb_build_object('authority', 'staging_sandbox', 'sandbox', true)
  );

  update public.budgets
  set status = 'accepted', updated_at = v_now
  where id = v_budget.id;

  perform public.transition_order_status(
    v_order.id,
    'quoted',
    'in_progress',
    'pay_quote',
    'Proposta paga em modo de teste.'
  );

  -- proposalApprovedAt is deliberately not written: it would let the older
  -- charge-based hold_payment action create a second payment for this order.
  update public.orders
  set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
        'paymentStatus', 'held',
        'escrowStatus', 'held',
        'paymentId', v_payment_ref,
        'paymentAmount', v_budget.amount_cents / 100.0,
        'paymentMethod', v_payment.method,
        'paymentConfirmedAt', v_now,
        'financialAuthority', 'staging_sandbox'
      ),
      updated_at = v_now
  where id = v_order.id
  returning * into v_order;

  perform public.create_transaction_notification(
    p_external_id := 'notif_' || replace(gen_random_uuid()::text, '-', ''),
    p_recipient_id := v_order.professional_id,
    p_type := 'payment_held',
    p_category := 'payments',
    p_title := 'Pagamento de teste confirmado',
    p_body := 'O cliente pagou a proposta em modo de teste. Nenhum valor real foi cobrado.',
    p_event_key := 'sandbox_payment_held:' || v_payment.id::text,
    p_target_url := 'pedidos.html?order=' || v_order.id::text,
    p_action_label := 'Ver pedido',
    p_order_external_id := v_order.id::text,
    p_conversation_external_id := v_conversation_ref,
    p_data := jsonb_build_object('paymentId', v_payment_ref, 'sandbox', true)
  );

  return jsonb_build_object(
    'updated', true,
    'action', 'pay_quote',
    'order', to_jsonb(v_order),
    'payment', to_jsonb(v_payment),
    'sandbox', true,
    'authority', 'staging_sandbox'
  );
end;
$function$;

revoke all on function private.finance_sandbox_pay_quote(uuid, jsonb)
  from public, anon, authenticated, service_role;

create or replace function private.finance_sandbox_pay_charge(
  p_actor_id uuid,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_charge_ref text := btrim(coalesce(p_payload ->> 'chargeId', ''));
  v_charge public.order_charges%rowtype;
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_conversation_ref text;
  v_event_key text;
  v_now timestamptz := now();
  v_method text := lower(btrim(coalesce(p_payload ->> 'method', 'pix')));
begin
  -- Also asserts that this is the staging project and that the account is active.
  perform private.finance_sandbox_set_actor(p_actor_id);

  if v_method not in ('pix', 'credit_card') then
    raise exception using errcode = '22023', message = 'DOKE_FINANCE_SANDBOX_PAYLOAD_INVALID';
  end if;

  select charge_row.* into v_charge
  from public.order_charges charge_row
  where charge_row.id::text = v_charge_ref
  for update;

  if v_charge.id is null then
    raise exception using errcode = 'P0002', message = 'DOKE_FINANCE_SANDBOX_CHARGE_NOT_FOUND';
  end if;

  select order_row.* into v_order
  from public.orders order_row
  where order_row.id = v_charge.order_id
  for update;

  if p_actor_id <> v_order.client_id then
    raise exception using errcode = '42501', message = 'DOKE_FINANCE_SANDBOX_CLIENT_REQUIRED';
  end if;

  v_event_key := 'sandbox_charge:' || v_charge.id::text;

  -- A repeated click or retry returns the payment already made.
  if v_charge.status = 'paid' then
    select payment_row.* into v_payment
    from public.payments payment_row
    where payment_row.event_key = v_event_key and payment_row.order_id = v_order.id;
    return jsonb_build_object('updated', false, 'action', 'pay_charge',
      'payment', to_jsonb(v_payment), 'sandbox', true, 'authority', 'staging_sandbox');
  end if;

  if v_charge.status <> 'sent' or exists (
    select 1 from public.messages message_row
    where message_row.id = v_charge.id and message_row.status = 'removed'
  ) then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_CHARGE_NOT_FOUND';
  end if;
  if v_order.status <> 'in_progress' or v_order.professional_id <> v_charge.professional_id then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_ORDER_NOT_IN_PROGRESS';
  end if;
  if coalesce(p_payload ->> 'expectedAmountCents', '') <> v_charge.amount_cents::text then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_QUOTE_CHANGED';
  end if;

  select coalesce(conversation_row.external_id, conversation_row.id::text) into v_conversation_ref
  from public.conversations conversation_row
  where conversation_row.order_id = v_order.id
  order by conversation_row.created_at desc
  limit 1;

  v_payment := public.record_order_payment(
    p_external_id := 'sandbox_payment_' || replace(v_charge.id::text, '-', ''),
    p_event_key := v_event_key,
    p_order_external_id := v_order.id::text,
    p_conversation_external_id := v_conversation_ref,
    p_message_external_id := null,
    p_gross_amount_cents := v_charge.amount_cents,
    p_charged_amount_cents := v_charge.amount_cents,
    p_discount_amount_cents := 0,
    p_method := 'sandbox_' || v_method,
    p_status := 'held',
    p_metadata := jsonb_build_object(
      'authority', 'staging_sandbox', 'sandbox', true, 'actorId', p_actor_id, 'chargeId', v_charge.id
    )
  );

  perform public.register_order_receivable(
    p_external_id := 'sandbox_wallet_tx_' || replace(v_charge.id::text, '-', ''),
    p_event_key := 'sandbox_receivable:' || v_event_key,
    p_payment_external_id := v_payment.id::text,
    p_order_external_id := v_order.id::text,
    p_conversation_external_id := v_conversation_ref,
    p_message_external_id := null,
    p_metadata := jsonb_build_object('authority', 'staging_sandbox', 'sandbox', true)
  );

  update public.order_charges set status = 'paid', paid_at = v_now where id = v_charge.id;

  perform public.create_transaction_notification(
    p_external_id := 'notif_' || replace(gen_random_uuid()::text, '-', ''),
    p_recipient_id := v_order.professional_id,
    p_type := 'payment_held',
    p_category := 'payments',
    p_title := 'Cobrança de teste paga',
    p_body := 'O cliente pagou a cobrança em modo de teste. Nenhum valor real foi cobrado.',
    p_event_key := 'sandbox_payment_held:' || v_payment.id::text,
    p_target_url := 'pedidos.html?order=' || v_order.id::text,
    p_action_label := 'Ver pedido',
    p_order_external_id := v_order.id::text,
    p_conversation_external_id := v_conversation_ref,
    p_data := jsonb_build_object('chargeId', v_charge.id, 'sandbox', true)
  );

  return jsonb_build_object('updated', true, 'action', 'pay_charge',
    'payment', to_jsonb(v_payment), 'sandbox', true, 'authority', 'staging_sandbox');
end;
$function$;

revoke all on function private.finance_sandbox_pay_charge(uuid, jsonb)
  from public, anon, authenticated, service_role;
