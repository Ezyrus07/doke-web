-- Staging only. The professional says the service is done, the client approves it and every
-- held test payment of the order is released in the same transaction.

create table public.order_completions (
  order_id uuid primary key references public.orders(id) on delete cascade,
  message_id uuid not null unique,
  status text not null default 'requested' check (status in ('requested', 'approved')),
  requested_at timestamptz not null default now(),
  approved_at timestamptz
);

-- Participants only read. Every write goes through the server functions below.
alter table public.order_completions enable row level security;
revoke all on table public.order_completions from public, anon, authenticated;
grant select on table public.order_completions to authenticated, service_role;

create policy order_completions_participants_select on public.order_completions
  for select to authenticated
  using (exists (
    select 1 from public.orders o
    where o.id = order_completions.order_id
      and (o.client_id = (select auth.uid()) or o.professional_id = (select auth.uid()))
  ));

-- transition_order_status can be called by both participants, so the database itself refuses
-- to start an order without a held payment, to cancel one that has money held, or to finish
-- one without the approval.
create or replace function private.enforce_order_payment_authority()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $function$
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
  return new;
end;
$function$;

revoke all on function private.enforce_order_payment_authority()
  from public, anon, authenticated, service_role;

create trigger trg_orders_payment_authority
  before update of status on public.orders
  for each row when (old.status is distinct from new.status)
  execute function private.enforce_order_payment_authority();

-- No new charge once the professional has said the service is done.
create or replace function private.refuse_charge_after_completion()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $function$
begin
  if exists (select 1 from public.order_completions c where c.order_id = new.order_id) then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_COMPLETION_REQUESTED';
  end if;
  return new;
end;
$function$;

revoke all on function private.refuse_charge_after_completion()
  from public, anon, authenticated, service_role;

create trigger trg_order_charges_completion_guard
  before insert on public.order_charges
  for each row execute function private.refuse_charge_after_completion();

create or replace function private.finance_sandbox_request_order_completion(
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
  v_completion public.order_completions%rowtype;
  v_conversation public.conversations%rowtype;
  v_message_id uuid := gen_random_uuid();
  v_body text := 'Serviço concluído. Confira e aprove para liberar o pagamento.';
  v_now timestamptz := now();
begin
  -- Also asserts that this is the staging project and that the account is active.
  perform private.finance_sandbox_set_actor(p_actor_id);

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

  select c.* into v_completion from public.order_completions c where c.order_id = v_order.id;
  -- A removed notice is sent again, otherwise the client would have nothing to approve.
  if v_completion.order_id is not null and (
    v_completion.status = 'approved' or not exists (
      select 1 from public.messages m where m.id = v_completion.message_id and m.status = 'removed'
    )
  ) then
    return jsonb_build_object('updated', false, 'action', 'request_order_completion',
      'completion', to_jsonb(v_completion), 'sandbox', true, 'authority', 'staging_sandbox');
  end if;

  if v_order.status <> 'in_progress' then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_ORDER_NOT_IN_PROGRESS';
  end if;
  if not exists (select 1 from public.payments p where p.order_id = v_order.id and p.status = 'held') then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_PAYMENT_REQUIRED';
  end if;

  -- A charge whose message was removed can no longer be paid, so it does not block.
  update public.order_charges charge_row
  set status = 'cancelled'
  where charge_row.order_id = v_order.id
    and charge_row.status = 'sent'
    and exists (
      select 1 from public.messages m where m.id = charge_row.id and m.status = 'removed'
    );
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

  insert into public.order_completions (order_id, message_id)
  values (v_order.id, v_message_id)
  on conflict (order_id) do update set message_id = excluded.message_id, requested_at = now()
  returning * into v_completion;

  insert into public.messages (id, conversation_id, sender_id, body, status, message_type, metadata, created_at)
  values (
    v_message_id, v_conversation.id, p_actor_id, v_body, 'sent', 'completion_request',
    jsonb_build_object('financialAuthority', 'staging_sandbox'), v_now
  );
  update public.conversations set last_message_at = v_now, updated_at = v_now
  where id = v_conversation.id;

  perform public.create_transaction_notification(
    p_external_id := 'notif_' || replace(gen_random_uuid()::text, '-', ''),
    p_recipient_id := v_order.client_id,
    p_type := 'completion_requested',
    p_category := 'payments',
    p_title := 'Serviço concluído',
    p_body := 'Confira o serviço e aprove para liberar o pagamento de teste.',
    p_event_key := 'sandbox_completion_requested:' || v_order.id::text,
    p_target_url := 'mensagens.html?order=' || v_order.id::text,
    p_action_label := 'Conferir',
    p_order_external_id := v_order.id::text,
    p_conversation_external_id := coalesce(v_conversation.external_id, v_conversation.id::text),
    p_data := jsonb_build_object('sandbox', true)
  );

  return jsonb_build_object('updated', true, 'action', 'request_order_completion',
    'completion', to_jsonb(v_completion), 'body', v_body, 'sandbox', true, 'authority', 'staging_sandbox');
end;
$function$;

revoke all on function private.finance_sandbox_request_order_completion(uuid, jsonb)
  from public, anon, authenticated, service_role;

create or replace function private.finance_sandbox_approve_order_completion(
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
  v_completion public.order_completions%rowtype;
  v_row record;
  v_total bigint;
  v_now timestamptz := now();
begin
  perform private.finance_sandbox_set_actor(p_actor_id);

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

  select c.* into v_completion from public.order_completions c where c.order_id = v_order.id for update;
  if v_completion.order_id is null then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_COMPLETION_NOT_REQUESTED';
  end if;
  if v_completion.status = 'approved' then
    return jsonb_build_object('updated', false, 'action', 'approve_order_completion',
      'completion', to_jsonb(v_completion), 'sandbox', true, 'authority', 'staging_sandbox');
  end if;
  if v_order.status <> 'in_progress' then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_ORDER_NOT_IN_PROGRESS';
  end if;

  perform 1 from public.payments p where p.order_id = v_order.id and p.status = 'held' for update;
  select coalesce(sum(p.charged_amount_cents), 0) into v_total
  from public.payments p where p.order_id = v_order.id and p.status = 'held';
  if v_total <= 0 then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_PAYMENT_REQUIRED';
  end if;
  -- The client only releases the total that was on screen.
  if coalesce(p_payload ->> 'expectedAmountCents', '') <> v_total::text then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_QUOTE_CHANGED';
  end if;

  for v_row in
    select p.id as payment_id, t.id as transaction_id
    from public.payments p
    left join public.transactions t on t.payment_id = p.id and t.order_id = p.order_id
    where p.order_id = v_order.id and p.status = 'held'
  loop
    -- Refuses an active dispute and moves the amount from pending to the wallet balance.
    perform public.release_order_receivable(
      v_row.transaction_id::text, v_row.payment_id::text, v_order.id::text, v_now
    );
  end loop;

  update public.order_completions set status = 'approved', approved_at = v_now
  where order_id = v_order.id
  returning * into v_completion;

  perform public.transition_order_status(
    v_order.id, 'in_progress', 'completed', 'approve_completion',
    'Cliente aprovou a conclusão em modo de teste.'
  );

  update public.orders
  set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
        'completionStatus', 'confirmed',
        'completionConfirmedAt', v_now,
        'paymentStatus', 'released',
        'escrowStatus', 'released'
      ),
      updated_at = v_now
  where id = v_order.id;

  perform public.create_transaction_notification(
    p_external_id := 'notif_' || replace(gen_random_uuid()::text, '-', ''),
    p_recipient_id := v_order.professional_id,
    p_type := 'payment_released',
    p_category := 'payments',
    p_title := 'Pagamento de teste liberado',
    p_body := 'O cliente aprovou o serviço. O valor de teste está no seu saldo.',
    p_event_key := 'sandbox_completion_approved:' || v_order.id::text,
    p_target_url := 'carteira.html',
    p_action_label := 'Ver carteira',
    p_order_external_id := v_order.id::text,
    p_conversation_external_id := null,
    p_data := jsonb_build_object('sandbox', true)
  );

  return jsonb_build_object('updated', true, 'action', 'approve_order_completion',
    'completion', to_jsonb(v_completion), 'releasedCents', v_total,
    'sandbox', true, 'authority', 'staging_sandbox');
end;
$function$;

revoke all on function private.finance_sandbox_approve_order_completion(uuid, jsonb)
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
  if v_action not in ('request_order_completion', 'approve_order_completion', 'create_charge', 'pay_charge', 'pay_quote', 'hold_payment', 'request_completion', 'release_payment') then
    raise exception using errcode = '22023', message = 'DOKE_FINANCE_SANDBOX_ACTION_INVALID';
  end if;

  case v_action
    when 'request_order_completion' then
      return private.finance_sandbox_request_order_completion(p_actor_id, p_payload);
    when 'approve_order_completion' then
      return private.finance_sandbox_approve_order_completion(p_actor_id, p_payload);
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
