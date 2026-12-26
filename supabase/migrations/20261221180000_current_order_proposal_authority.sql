begin;

-- Called under the order lock. No timestamp can make a historical proposal current.
create or replace function private.current_sent_order_proposal_id(p_order_id uuid, p_professional_id uuid)
returns uuid language sql stable set search_path = '' as $function$
  select b.id
  from public.budgets b
  where b.order_id = p_order_id
    and b.professional_id = p_professional_id
    and b.status = 'sent'
    and not exists (
      select 1 from public.budgets other
      where other.order_id = b.order_id
        and other.professional_id = b.professional_id
        and other.status = 'sent'
        and other.id <> b.id
    )
$function$;

revoke all on function private.current_sent_order_proposal_id(uuid, uuid)
  from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.guard_order_budget_after_approval()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform 1 from public.orders where id = new.order_id for update;
  if exists (
    select 1 from private.order_proposal_approvals where order_id = new.order_id
  ) then
    raise exception using errcode = 'P0001', message = 'DOKE_PROPOSAL_ALREADY_APPROVED';
  end if;
  -- A replacement and its predecessor are changed in the same locked transaction.
  if new.status = 'sent' and exists (
    select 1 from public.orders
    where id = new.order_id and professional_id = new.professional_id
  ) then
    update public.budgets
    set status = 'cancelled', updated_at = pg_catalog.now()
    where order_id = new.order_id
      and professional_id = new.professional_id
      and status = 'sent';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.approve_order_proposal_command(p_order_id uuid, p_budget_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
  v_budget public.budgets;
  v_decision private.order_proposal_approvals;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'DOKE_ORDER_AUTH_REQUIRED';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.client_id is distinct from v_actor then
    raise exception using errcode = '42501', message = 'DOKE_ORDER_CLIENT_REQUIRED';
  end if;

  select * into v_decision
  from private.order_proposal_approvals where order_id = p_order_id;

  if found then
    if v_decision.budget_id is distinct from p_budget_id then
      raise exception using errcode = 'P0001', message = 'DOKE_PROPOSAL_CHANGED';
    end if;
  else
    if v_order.status <> 'quoted' then
      raise exception using errcode = 'P0001', message = 'DOKE_ORDER_CONFLICT';
    end if;
    select * into v_budget
    from public.budgets
    where id = private.current_sent_order_proposal_id(p_order_id, v_order.professional_id)
    for update;

    if not found or v_budget.id is distinct from p_budget_id then
      raise exception using errcode = 'P0001', message = 'DOKE_PROPOSAL_CHANGED';
    end if;
    if v_budget.professional_id is distinct from v_order.professional_id
      or v_budget.status <> 'sent' or coalesce(v_budget.amount_cents, 0) <= 0
      or v_budget.currency <> 'BRL'
      or (v_budget.valid_until is not null and v_budget.valid_until <= clock_timestamp()) then
      raise exception using errcode = 'P0001', message = 'DOKE_PROPOSAL_UNAVAILABLE';
    end if;

    insert into private.order_proposal_approvals (order_id, budget_id, client_id, budget_snapshot)
    values (p_order_id, p_budget_id, v_actor, to_jsonb(v_budget))
    returning * into v_decision;

    -- Orders writers serialize on the parent row, including status projections.
    insert into private.order_domain_events (
      event_key, order_id, sequence_no, event_type, previous_status, next_status,
      actor_id, actor_role, action, payload, cache_tags, created_at
    ) values (
      'order:' || p_order_id || ':proposal-approved:' || p_budget_id,
      p_order_id,
      (select coalesce(max(e.sequence_no), 0) + 1 from private.order_domain_events e where e.order_id = p_order_id),
      'order.proposal_approved', v_order.status, v_order.status,
      v_actor, 'client', 'approveProposal',
      jsonb_build_object('orderId', p_order_id, 'budgetId', p_budget_id, 'amountCents', v_budget.amount_cents,
        'currency', v_budget.currency, 'clientId', v_actor, 'professionalId', v_order.professional_id,
        'occurredAt', v_decision.approved_at),
      array['order:' || p_order_id, 'orders:client:' || v_actor,
        'orders:professional:' || v_order.professional_id, 'conversation:order:' || p_order_id],
      v_decision.approved_at
    );
  end if;

  return jsonb_build_object(
    'order', to_jsonb(v_order),
    'budget', v_decision.budget_snapshot,
    'decision', jsonb_build_object('budgetId', v_decision.budget_id, 'approvedAt', v_decision.approved_at,
      'amountCents', (v_decision.budget_snapshot ->> 'amount_cents')::integer,
      'currency', v_decision.budget_snapshot ->> 'currency')
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.reject_order_proposal_command(p_order_id uuid, p_budget_id uuid, p_note text)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
  v_budget public.budgets;
  v_conversation uuid;
  v_reason text := left(btrim(coalesce(p_note, '')), 500);
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_actor is null or not found or v_order.client_id is distinct from v_actor then
    raise exception using errcode = '42501', message = 'DOKE_ORDER_CLIENT_REQUIRED';
  end if;
  if v_reason = '' then
    raise exception using errcode = '22023', message = 'DOKE_PROPOSAL_REASON_REQUIRED';
  end if;

  if exists (select 1 from private.order_proposal_approvals where order_id = p_order_id)
     or exists (select 1 from public.payments where order_id = p_order_id and status in ('processing', 'held', 'released')) then
    raise exception using errcode = 'P0001', message = 'DOKE_PROPOSAL_ALREADY_APPROVED';
  end if;
  if v_order.status = 'accepted'
     and (v_order.metadata #>> '{lastProposalRejection,budgetId}') = p_budget_id::text
     and exists (
       select 1 from public.budgets where id = p_budget_id and order_id = p_order_id
         and professional_id = v_order.professional_id and status = 'declined'
     ) then
    return v_order;
  end if;

  select * into v_budget from public.budgets
  where id = private.current_sent_order_proposal_id(p_order_id, v_order.professional_id)
  for update;
  if not found or v_order.status <> 'quoted' or v_budget.id is distinct from p_budget_id then
    raise exception using errcode = '40001', message = 'DOKE_ORDER_CONFLICT';
  end if;

  update public.budgets set status = 'declined', declined_at = now(), decline_reason = v_reason, updated_at = now()
  where id = v_budget.id;
  perform public.transition_order_status(p_order_id, 'quoted', 'accepted', 'reject_proposal', v_reason);
  update public.orders
     set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
       'lastProposalRejection', jsonb_build_object('budgetId', v_budget.id, 'reason', v_reason, 'rejectedAt', now())
     )
   where id = p_order_id returning * into v_order;
  select c.id into v_conversation from public.conversations c
   where c.order_id = p_order_id and c.client_id = v_order.client_id
     and c.professional_id = v_order.professional_id
   order by c.created_at desc, c.id desc limit 1;
  if v_conversation is not null then
    insert into public.messages (conversation_id, sender_id, body, status, message_type, metadata)
    values (v_conversation, v_actor, 'Proposta recusada pelo cliente. Motivo: ' || v_reason,
      'sent', 'text', jsonb_build_object('budgetId', v_budget.id));
    update public.conversations set last_message_at = now(), updated_at = now()
    where id = v_conversation;
  end if;
  return v_order;
end;
$function$;

CREATE OR REPLACE FUNCTION private.finance_sandbox_pay_current_quote(p_actor_id uuid, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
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
    and budget_row.id::text = p_payload->>'budgetId'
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

CREATE OR REPLACE FUNCTION private.finance_sandbox_pay_quote(p_actor_id uuid, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
  v_order public.orders;
  v_budget public.budgets;
  v_decision private.order_proposal_approvals;
  v_order_ref text := btrim(coalesce(p_payload->>'orderId', ''));
  v_expected_budget text := nullif(btrim(p_payload->>'budgetId'), '');
begin
  perform private.assert_staging_finance_sandbox();
  select * into v_order from public.orders
    where id::text = v_order_ref or external_id = v_order_ref
    order by (id::text = v_order_ref) desc limit 1 for update;
  if not found or v_order.client_id is distinct from p_actor_id then
    raise exception using errcode = '42501', message = 'DOKE_FINANCE_SANDBOX_CLIENT_REQUIRED';
  end if;
  select * into v_decision from private.order_proposal_approvals
    where order_id = v_order.id;
  if found then
    select * into v_budget from public.budgets
      where id = v_decision.budget_id and order_id = v_order.id
        and professional_id = v_order.professional_id for update;
    if (v_expected_budget is distinct from v_decision.budget_id::text
        and (v_expected_budget is not null or exists (
          select 1 from public.budgets other
          where other.order_id = v_order.id and other.id <> v_decision.budget_id
        )))
       or v_decision.client_id is distinct from p_actor_id
       or v_budget.id is null
       or v_budget.status not in ('sent', 'accepted')
       or v_budget.amount_cents::text is distinct from (v_decision.budget_snapshot->>'amount_cents')
       or v_budget.currency is distinct from (v_decision.budget_snapshot->>'currency') then
      raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_QUOTE_CHANGED';
    end if;
  else
    -- Compatibility with the single-version sandbox flow. A reissued proposal requires approval.
    select * into v_budget from public.budgets b
      where b.order_id = v_order.id and b.professional_id = v_order.professional_id
        and not exists (select 1 from public.budgets other
          where other.order_id = b.order_id and other.id <> b.id)
      for update;
    if not found then
      raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_QUOTE_NOT_PAYABLE';
    end if;
    if v_expected_budget is not null and v_expected_budget is distinct from v_budget.id::text then
      raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_QUOTE_CHANGED';
    end if;
  end if;
  return private.finance_sandbox_pay_current_quote(p_actor_id, p_payload || jsonb_build_object('budgetId', v_budget.id));
end;
$function$;

notify pgrst, 'reload schema';

commit;
