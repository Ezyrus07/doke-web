-- Staging only. Optional result photo on approval, contest with reason and photo, evidence kept
-- in a private bucket that nobody can change or delete.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('order-evidence', 'order-evidence', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

-- Only the client uploads, into their own folder, while the order is in progress.
create policy order_evidence_client_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'order-evidence'
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and exists (
      select 1 from public.orders o
      where o.id::text = (storage.foldername(objects.name))[1]
        and o.status = 'in_progress'
        and o.client_id = (select auth.uid())
    )
  );

-- Both participants and support read. There is no update or delete policy.
create policy order_evidence_participants_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'order-evidence'
    and exists (
      select 1 from public.orders o
      where o.id::text = (storage.foldername(objects.name))[1]
        and ((select auth.uid()) in (o.client_id, o.professional_id) or public.is_support_or_admin())
    )
  );

alter table public.order_completions add column evidence_path text;
alter table public.order_completions drop constraint order_completions_status_check;
alter table public.order_completions add constraint order_completions_status_check
  check (status in ('requested', 'approved', 'contested'));

-- Accepts only a file that exists, in this order's folder, sent by this account.
create or replace function private.order_evidence_path(p_order_id uuid, p_actor_id uuid, p_path text)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_path text := btrim(coalesce(p_path, ''));
begin
  if v_path = '' then
    return null;
  end if;
  if not exists (
    select 1 from storage.objects file
    where file.bucket_id = 'order-evidence'
      and file.name = v_path
      and file.name like p_order_id::text || '/' || p_actor_id::text || '/%'
  ) then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_EVIDENCE_INVALID';
  end if;
  return v_path;
end;
$function$;

revoke all on function private.order_evidence_path(uuid, uuid, text)
  from public, anon, authenticated, service_role;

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
  if old.status = 'in_progress' and new.status = 'disputed' and not exists (
    select 1 from public.payment_disputes d where d.order_id = new.id and d.status = 'open'
  ) then
    raise exception using errcode = '23514', message = 'DOKE_ORDER_DISPUTE_REQUIRED';
  end if;
  return new;
end;
$function$;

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
  v_photo text;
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

  v_photo := private.order_evidence_path(v_order.id, p_actor_id, p_payload ->> 'photoPath');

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

  update public.order_completions set status = 'approved', approved_at = v_now, evidence_path = v_photo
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

create or replace function private.finance_sandbox_contest_order_completion(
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
  v_reason text := btrim(coalesce(p_payload ->> 'reason', ''));
  v_description text := btrim(coalesce(p_payload ->> 'description', ''));
  v_order public.orders%rowtype;
  v_completion public.order_completions%rowtype;
  v_conversation_id uuid;
  v_payment_id uuid;
  v_transaction_id uuid;
  v_dispute_id uuid;
  v_photo text;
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
  if v_completion.status = 'contested' then
    return jsonb_build_object('updated', false, 'action', 'contest_order_completion',
      'completion', to_jsonb(v_completion), 'sandbox', true, 'authority', 'staging_sandbox');
  end if;
  if v_order.status <> 'in_progress' then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_ORDER_NOT_IN_PROGRESS';
  end if;
  if v_reason not in ('Serviço não realizado', 'Serviço incompleto', 'Resultado diferente do combinado', 'Outro motivo')
     or char_length(v_description) not between 10 and 2000 then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_CONTEST_INVALID';
  end if;

  v_photo := private.order_evidence_path(v_order.id, p_actor_id, p_payload ->> 'photoPath');
  select p.id into v_payment_id from public.payments p
  where p.order_id = v_order.id and p.status = 'held' order by p.created_at desc limit 1;
  select t.id into v_transaction_id from public.transactions t
  where t.order_id = v_order.id and t.payment_id = v_payment_id limit 1;
  select c.id into v_conversation_id from public.conversations c
  where c.order_id = v_order.id order by c.created_at desc limit 1;

  -- An open dispute is what keeps release_order_receivable from paying.
  insert into public.payment_disputes (
    order_id, client_id, professional_id, opened_by, reason, description,
    payment_id, transaction_id, conversation_id, metadata
  ) values (
    v_order.id, v_order.client_id, v_order.professional_id, p_actor_id, v_reason, v_description,
    v_payment_id, v_transaction_id, v_conversation_id,
    jsonb_build_object('financialAuthority', 'staging_sandbox', 'evidencePath', v_photo)
  ) returning id into v_dispute_id;

  -- Same marks as the wallet dispute command, on every held amount of the order.
  update public.transactions set release_status = 'contestacao', updated_at = v_now
  where order_id = v_order.id and status = 'held';
  update public.wallet_receivables set status = 'blocked', updated_at = v_now
  where transaction_id in (
    select t.id from public.transactions t where t.order_id = v_order.id and t.status = 'held'
  );

  insert into public.dispute_events (dispute_id, actor_id, event_type, note)
  values (v_dispute_id, p_actor_id, 'opened', v_description);

  update public.order_completions set status = 'contested'
  where order_id = v_order.id
  returning * into v_completion;

  perform public.transition_order_status(
    v_order.id, 'in_progress', 'disputed', 'contest_completion',
    'Cliente contestou a conclusão em modo de teste.'
  );

  if v_conversation_id is not null then
    insert into public.messages (conversation_id, sender_id, body, status, message_type, metadata, created_at)
    values (
      v_conversation_id, p_actor_id,
      'Contestação aberta: ' || v_reason || '. O pagamento continua retido até a análise.',
      'sent', 'completion_contest',
      jsonb_build_object('financialAuthority', 'staging_sandbox'), v_now
    );
    update public.conversations set last_message_at = v_now, updated_at = v_now
    where id = v_conversation_id;
  end if;

  perform public.create_transaction_notification(
    p_external_id := 'notif_' || replace(gen_random_uuid()::text, '-', ''),
    p_recipient_id := v_order.professional_id,
    p_type := 'completion_contested',
    p_category := 'payments',
    p_title := 'Conclusão contestada',
    p_body := 'O cliente contestou o serviço. O valor continua retido.',
    p_event_key := 'sandbox_completion_contested:' || v_order.id::text,
    p_target_url := 'mensagens.html?order=' || v_order.id::text,
    p_action_label := 'Ver contestação',
    p_order_external_id := v_order.id::text,
    p_conversation_external_id := null,
    p_data := jsonb_build_object('sandbox', true)
  );

  return jsonb_build_object('updated', true, 'action', 'contest_order_completion',
    'completion', to_jsonb(v_completion), 'sandbox', true, 'authority', 'staging_sandbox');
end;
$function$;

revoke all on function private.finance_sandbox_contest_order_completion(uuid, jsonb)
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
  if v_action not in ('request_order_completion', 'approve_order_completion', 'contest_order_completion', 'create_charge', 'pay_charge', 'pay_quote', 'hold_payment', 'request_completion', 'release_payment') then
    raise exception using errcode = '22023', message = 'DOKE_FINANCE_SANDBOX_ACTION_INVALID';
  end if;

  case v_action
    when 'request_order_completion' then
      return private.finance_sandbox_request_order_completion(p_actor_id, p_payload);
    when 'approve_order_completion' then
      return private.finance_sandbox_approve_order_completion(p_actor_id, p_payload);
    when 'contest_order_completion' then
      return private.finance_sandbox_contest_order_completion(p_actor_id, p_payload);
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
