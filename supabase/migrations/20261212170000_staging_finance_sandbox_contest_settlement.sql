-- Staging only. The professional answers a contest once, and the client can end it by releasing
-- the held payments. An administrator decision is still not part of this.

-- The professional may add one photo to the answer while the order is contested.
create policy order_evidence_professional_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'order-evidence'
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and exists (
      select 1 from public.orders o
      where o.id::text = (storage.foldername(objects.name))[1]
        and o.status = 'disputed'
        and o.professional_id = (select auth.uid())
    )
  );

create or replace function private.finance_sandbox_respond_contest(p_actor_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_order_ref text := btrim(coalesce(p_payload ->> 'orderId', ''));
  v_response text := btrim(coalesce(p_payload ->> 'response', ''));
  v_order public.orders%rowtype;
  v_dispute public.payment_disputes%rowtype;
  v_photo text;
  v_now timestamptz := now();
begin
  perform private.finance_sandbox_set_actor(p_actor_id);

  select order_row.* into v_order from public.orders order_row
  where order_row.id::text = v_order_ref or order_row.external_id = v_order_ref
  limit 1 for update;
  if v_order.id is null then
    raise exception using errcode = 'P0002', message = 'DOKE_FINANCE_SANDBOX_ORDER_NOT_FOUND';
  end if;
  if p_actor_id <> v_order.professional_id then
    raise exception using errcode = '42501', message = 'DOKE_FINANCE_SANDBOX_PROFESSIONAL_REQUIRED';
  end if;

  select d.* into v_dispute from public.payment_disputes d
  where d.order_id = v_order.id order by d.created_at desc limit 1 for update;
  if v_dispute.id is null or v_dispute.status not in ('open', 'responded') then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_CONTEST_NOT_OPEN';
  end if;
  -- One answer only, so what the client read cannot change afterwards.
  if v_dispute.status = 'responded' then
    return jsonb_build_object('updated', false, 'action', 'respond_contest', 'sandbox', true, 'authority', 'staging_sandbox');
  end if;
  if char_length(v_response) not between 10 and 2000 then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_CONTEST_INVALID';
  end if;

  v_photo := private.order_evidence_path(v_order.id, p_actor_id, p_payload ->> 'photoPath');
  update public.payment_disputes set
    status = 'responded', professional_response = v_response, response_at = v_now, updated_at = v_now,
    metadata = metadata || jsonb_build_object('responsePhotoPath', v_photo)
  where id = v_dispute.id;
  insert into public.dispute_events (dispute_id, actor_id, event_type, note)
  values (v_dispute.id, p_actor_id, 'professional_responded', v_response);

  if v_dispute.conversation_id is not null then
    insert into public.messages (conversation_id, sender_id, body, status, message_type, metadata, created_at)
    values (v_dispute.conversation_id, p_actor_id, 'Respondi à contestação. Veja no cartão do serviço.',
      'sent', 'completion_contest_response', jsonb_build_object('financialAuthority', 'staging_sandbox'), v_now);
    update public.conversations set last_message_at = v_now, updated_at = v_now
    where id = v_dispute.conversation_id;
  end if;

  perform public.create_transaction_notification(
    p_external_id := 'notif_' || replace(gen_random_uuid()::text, '-', ''),
    p_recipient_id := v_order.client_id,
    p_type := 'contest_responded',
    p_category := 'payments',
    p_title := 'Contestação respondida',
    p_body := 'O profissional respondeu à sua contestação.',
    p_event_key := 'sandbox_contest_responded:' || v_order.id::text,
    p_target_url := 'mensagens.html?order=' || v_order.id::text,
    p_action_label := 'Ver resposta',
    p_order_external_id := v_order.id::text,
    p_conversation_external_id := null,
    p_data := jsonb_build_object('sandbox', true)
  );

  return jsonb_build_object('updated', true, 'action', 'respond_contest', 'sandbox', true, 'authority', 'staging_sandbox');
end;
$function$;

revoke all on function private.finance_sandbox_respond_contest(uuid, jsonb)
  from public, anon, authenticated, service_role;

create or replace function private.finance_sandbox_withdraw_contest(p_actor_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_order_ref text := btrim(coalesce(p_payload ->> 'orderId', ''));
  v_order public.orders%rowtype;
  v_dispute public.payment_disputes%rowtype;
  v_row record;
  v_total bigint;
  v_now timestamptz := now();
begin
  perform private.finance_sandbox_set_actor(p_actor_id);

  select order_row.* into v_order from public.orders order_row
  where order_row.id::text = v_order_ref or order_row.external_id = v_order_ref
  limit 1 for update;
  if v_order.id is null then
    raise exception using errcode = 'P0002', message = 'DOKE_FINANCE_SANDBOX_ORDER_NOT_FOUND';
  end if;
  if p_actor_id <> v_order.client_id then
    raise exception using errcode = '42501', message = 'DOKE_FINANCE_SANDBOX_CLIENT_REQUIRED';
  end if;

  select d.* into v_dispute from public.payment_disputes d
  where d.order_id = v_order.id order by d.created_at desc limit 1 for update;
  if v_dispute.id is not null and v_dispute.status = 'released' then
    return jsonb_build_object('updated', false, 'action', 'withdraw_contest', 'sandbox', true, 'authority', 'staging_sandbox');
  end if;
  -- Once support is analysing it, the client can no longer end it alone.
  if v_dispute.id is null or v_dispute.status not in ('open', 'responded') or v_order.status <> 'disputed' then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_CONTEST_NOT_OPEN';
  end if;

  perform 1 from public.payments p where p.order_id = v_order.id and p.status = 'held' for update;
  select coalesce(sum(p.charged_amount_cents), 0) into v_total
  from public.payments p where p.order_id = v_order.id and p.status = 'held';
  if v_total <= 0 or coalesce(p_payload ->> 'expectedAmountCents', '') <> v_total::text then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_QUOTE_CHANGED';
  end if;

  -- The dispute is closed first: an open one is what blocks the release.
  update public.payment_disputes set
    status = 'released', resolution = 'release_professional', resolved_by = p_actor_id,
    resolved_at = v_now, updated_at = v_now
  where id = v_dispute.id;
  insert into public.dispute_events (dispute_id, actor_id, event_type, note)
  values (v_dispute.id, p_actor_id, 'released', 'Cliente encerrou a contestação e liberou o pagamento.');

  for v_row in
    select p.id as payment_id, t.id as transaction_id
    from public.payments p
    left join public.transactions t on t.payment_id = p.id and t.order_id = p.order_id
    where p.order_id = v_order.id and p.status = 'held'
  loop
    perform public.release_order_receivable(
      v_row.transaction_id::text, v_row.payment_id::text, v_order.id::text, v_now
    );
  end loop;

  update public.order_completions set status = 'approved', approved_at = v_now
  where order_id = v_order.id;

  -- Participants cannot leave "disputed" on their own. This function has already checked who
  -- is asking, so it changes the status with server authority.
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.orders set
    status = 'completed',
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
      'completionStatus', 'confirmed', 'completionConfirmedAt', v_now,
      'paymentStatus', 'released', 'escrowStatus', 'released'),
    updated_at = v_now
  where id = v_order.id;
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  if v_dispute.conversation_id is not null then
    insert into public.messages (conversation_id, sender_id, body, status, message_type, metadata, created_at)
    values (v_dispute.conversation_id, p_actor_id, 'Contestação encerrada. O pagamento foi liberado.',
      'sent', 'completion_contest_closed', jsonb_build_object('financialAuthority', 'staging_sandbox'), v_now);
    update public.conversations set last_message_at = v_now, updated_at = v_now
    where id = v_dispute.conversation_id;
  end if;

  perform public.create_transaction_notification(
    p_external_id := 'notif_' || replace(gen_random_uuid()::text, '-', ''),
    p_recipient_id := v_order.professional_id,
    p_type := 'payment_released',
    p_category := 'payments',
    p_title := 'Contestação encerrada',
    p_body := 'O cliente encerrou a contestação. O valor de teste está no seu saldo.',
    p_event_key := 'sandbox_contest_withdrawn:' || v_order.id::text,
    p_target_url := 'carteira.html',
    p_action_label := 'Ver carteira',
    p_order_external_id := v_order.id::text,
    p_conversation_external_id := null,
    p_data := jsonb_build_object('sandbox', true)
  );

  return jsonb_build_object('updated', true, 'action', 'withdraw_contest', 'releasedCents', v_total,
    'sandbox', true, 'authority', 'staging_sandbox');
end;
$function$;

revoke all on function private.finance_sandbox_withdraw_contest(uuid, jsonb)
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
  if v_action not in ('request_order_completion', 'approve_order_completion', 'contest_order_completion', 'respond_contest', 'withdraw_contest', 'create_charge', 'pay_charge', 'pay_quote', 'hold_payment', 'request_completion', 'release_payment') then
    raise exception using errcode = '22023', message = 'DOKE_FINANCE_SANDBOX_ACTION_INVALID';
  end if;

  case v_action
    when 'request_order_completion' then
      return private.finance_sandbox_request_order_completion(p_actor_id, p_payload);
    when 'approve_order_completion' then
      return private.finance_sandbox_approve_order_completion(p_actor_id, p_payload);
    when 'contest_order_completion' then
      return private.finance_sandbox_contest_order_completion(p_actor_id, p_payload);
    when 'respond_contest' then
      return private.finance_sandbox_respond_contest(p_actor_id, p_payload);
    when 'withdraw_contest' then
      return private.finance_sandbox_withdraw_contest(p_actor_id, p_payload);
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
