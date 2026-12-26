-- Staging only. The professional chooses how many installments an extra charge is shown in.
-- The test payment still holds the whole amount at once.

alter table public.order_charges
  add column installments smallint not null default 1 check (installments in (1, 2, 3, 4, 6));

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
  v_installments_text text := coalesce(p_payload ->> 'installments', '1');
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
  if v_installments_text not in ('1', '2', '3', '4', '6') then
    raise exception using errcode = '22023', message = 'DOKE_FINANCE_SANDBOX_INSTALLMENTS_INVALID';
  end if;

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

  insert into public.order_charges (order_id, professional_id, amount_cents, description, installments)
  values (v_order.id, p_actor_id, v_amount, nullif(v_description, ''), v_installments_text::smallint)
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
