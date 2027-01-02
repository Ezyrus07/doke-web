-- Staging-only extra charges on an order in progress, paid with the same simulated payment.
-- Charges have their own table because the latest budget is the order's price everywhere.
-- A charge and its chat message share an id: only the server creates both, so the chat
-- recognises a real charge without trusting anything written in the message.

create table public.order_charges (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  professional_id uuid not null references public.users(id),
  amount_cents integer not null check (amount_cents between 100 and 100000000),
  description text check (char_length(description) <= 500),
  status text not null default 'sent' check (status in ('sent', 'paid', 'cancelled')),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create unique index order_charges_one_open_per_order
  on public.order_charges (order_id) where status = 'sent';
create index order_charges_order_id on public.order_charges (order_id);

-- Participants only read. Every write goes through the server functions below.
alter table public.order_charges enable row level security;
revoke all on table public.order_charges from public, anon, authenticated;
grant select on table public.order_charges to authenticated, service_role;

create policy order_charges_participants_select on public.order_charges
  for select to authenticated
  using (exists (
    select 1 from public.orders o
    where o.id = order_charges.order_id
      and (o.client_id = (select auth.uid()) or o.professional_id = (select auth.uid()))
  ));

create or replace function private.finance_sandbox_create_charge(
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
  v_amount_text text := coalesce(p_payload ->> 'amountCents', '');
  v_description text := left(btrim(coalesce(p_payload ->> 'description', '')), 500);
  v_amount integer;
  v_order public.orders%rowtype;
  v_conversation public.conversations%rowtype;
  v_charge public.order_charges%rowtype;
  v_body text;
  v_now timestamptz := now();
begin
  -- Also asserts that this is the staging project and that the account is active.
  perform private.finance_sandbox_set_actor(p_actor_id);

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
  if p_actor_id <> v_order.professional_id then
    raise exception using errcode = '42501', message = 'DOKE_FINANCE_SANDBOX_PROFESSIONAL_REQUIRED';
  end if;
  if v_order.status <> 'in_progress' then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_ORDER_NOT_IN_PROGRESS';
  end if;
  if v_amount_text !~ '^[0-9]{1,9}$' or v_amount_text::integer not between 100 and 100000000 then
    raise exception using errcode = '22023', message = 'DOKE_FINANCE_SANDBOX_AMOUNT_INVALID';
  end if;
  v_amount := v_amount_text::integer;

  -- A charge whose message the professional removed can no longer be paid, so it stops counting.
  update public.order_charges charge_row
  set status = 'cancelled'
  where charge_row.order_id = v_order.id
    and charge_row.status = 'sent'
    and exists (
      select 1 from public.messages message_row
      where message_row.id = charge_row.id and message_row.status = 'removed'
    );

  -- One open charge at a time, which also stops a double click from creating two.
  if exists (
    select 1 from public.order_charges charge_row
    where charge_row.order_id = v_order.id and charge_row.status = 'sent'
  ) then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_CHARGE_OPEN';
  end if;

  select conversation_row.* into v_conversation
  from public.conversations conversation_row
  where conversation_row.order_id = v_order.id
  order by conversation_row.created_at desc
  limit 1;

  if v_conversation.id is null then
    raise exception using errcode = 'P0002', message = 'DOKE_FINANCE_SANDBOX_CONVERSATION_NOT_FOUND';
  end if;

  insert into public.order_charges (order_id, professional_id, amount_cents, description)
  values (v_order.id, p_actor_id, v_amount, nullif(v_description, ''))
  returning * into v_charge;

  v_body := 'Cobrança enviada: R$ '
    || translate(to_char(v_amount / 100.0, 'FM999,999,990.00'), ',.', '.,')
    || case when v_description = '' then '' else ' - ' || v_description end;

  insert into public.messages (id, conversation_id, sender_id, body, status, message_type, metadata, created_at)
  values (
    v_charge.id, v_conversation.id, p_actor_id, v_body, 'sent', 'extra_charge',
    jsonb_build_object('financialKind', 'charge', 'chargeId', v_charge.id, 'financialAuthority', 'staging_sandbox'),
    v_now
  );

  update public.conversations
  set last_message_at = v_now, updated_at = v_now
  where id = v_conversation.id;

  perform public.create_transaction_notification(
    p_external_id := 'notif_' || replace(gen_random_uuid()::text, '-', ''),
    p_recipient_id := v_order.client_id,
    p_type := 'charge_created',
    p_category := 'payments',
    p_title := 'Nova cobrança de teste',
    p_body := 'O profissional enviou uma cobrança. Nenhum valor real será cobrado.',
    p_event_key := 'sandbox_charge:' || v_charge.id::text,
    p_target_url := 'mensagens.html?order=' || v_order.id::text,
    p_action_label := 'Ver cobrança',
    p_order_external_id := v_order.id::text,
    p_conversation_external_id := coalesce(v_conversation.external_id, v_conversation.id::text),
    p_data := jsonb_build_object('chargeId', v_charge.id, 'sandbox', true)
  );

  return jsonb_build_object(
    'updated', true,
    'action', 'create_charge',
    'charge', to_jsonb(v_charge),
    'body', v_body,
    'sandbox', true,
    'authority', 'staging_sandbox'
  );
end;
$function$;

revoke all on function private.finance_sandbox_create_charge(uuid, jsonb)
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
begin
  -- Also asserts that this is the staging project and that the account is active.
  perform private.finance_sandbox_set_actor(p_actor_id);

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
    p_method := 'sandbox_pix',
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

create or replace function public.execute_staging_finance_sandbox_internal(
  p_actor_id uuid,
  p_action text,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_action text := lower(btrim(coalesce(p_action, '')));
begin
  if v_action not in ('create_charge', 'pay_charge', 'pay_quote', 'hold_payment', 'request_completion', 'release_payment') then
    raise exception using errcode = '22023', message = 'DOKE_FINANCE_SANDBOX_ACTION_INVALID';
  end if;

  case v_action
    when 'create_charge' then
      return private.finance_sandbox_create_charge(p_actor_id, p_payload);
    when 'pay_charge' then
      return private.finance_sandbox_pay_charge(p_actor_id, p_payload);
    when 'pay_quote' then
      return private.finance_sandbox_pay_quote(p_actor_id, p_payload);
    when 'hold_payment' then
      return private.finance_sandbox_hold_payment(p_actor_id, p_payload);
    when 'request_completion' then
      return private.finance_sandbox_request_completion(p_actor_id, p_payload);
    when 'release_payment' then
      return private.finance_sandbox_release_payment(p_actor_id, p_payload);
  end case;
end;
$function$;

revoke all on function public.execute_staging_finance_sandbox_internal(uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.execute_staging_finance_sandbox_internal(uuid, text, jsonb)
  to service_role;
