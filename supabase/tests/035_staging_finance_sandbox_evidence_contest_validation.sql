-- Staging only. Needs one paid order in progress. Rolls back.
begin;

do $test$
declare
  v_order public.orders%rowtype;
  v_other uuid;
  v_photo text;
  v_total bigint;
  v_result jsonb;
  v_payload jsonb;
begin
  select o.* into v_order from public.orders o
  join public.conversations c on c.order_id = o.id
  where o.status = 'in_progress'
    and exists (select 1 from public.payments p where p.order_id = o.id and p.status = 'held')
  limit 1;
  if v_order.id is null then raise exception 'TEST_FIXTURE: no paid order in progress'; end if;
  delete from public.order_completions where order_id = v_order.id;
  update public.order_charges set status = 'cancelled' where order_id = v_order.id and status = 'sent';
  select id into v_other from public.users
  where status = 'active' and id not in (v_order.client_id, v_order.professional_id) limit 1;

  -- A participant cannot mark the order as disputed without opening a dispute.
  perform private.finance_sandbox_set_actor(v_order.professional_id);
  begin
    perform public.transition_order_status(v_order.id, 'in_progress', 'disputed', 'dispute', null);
    raise exception 'TEST_FAILED: disputed without dispute';
  exception when others then
    if sqlerrm <> 'DOKE_ORDER_DISPUTE_REQUIRED' then raise; end if;
  end;

  perform public.execute_staging_finance_sandbox_internal(
    v_order.professional_id, 'request_order_completion', jsonb_build_object('orderId', v_order.id));

  v_photo := v_order.id::text || '/' || v_order.client_id::text || '/prova.jpg';
  insert into storage.objects (bucket_id, name) values ('order-evidence', v_photo);
  v_payload := jsonb_build_object('orderId', v_order.id, 'reason', 'Serviço incompleto',
    'description', 'Faltou terminar a limpeza.', 'photoPath', v_photo);

  foreach v_other in array array[v_order.professional_id, v_other] loop
    begin
      perform public.execute_staging_finance_sandbox_internal(v_other, 'contest_order_completion', v_payload);
      raise exception 'TEST_FAILED: non-client contested';
    exception when others then
      if sqlerrm <> 'DOKE_FINANCE_SANDBOX_CLIENT_REQUIRED' then raise; end if;
    end;
  end loop;

  begin
    perform public.execute_staging_finance_sandbox_internal(v_order.client_id, 'contest_order_completion',
      v_payload || jsonb_build_object('photoPath', v_order.id::text || '/outro/prova.jpg'));
    raise exception 'TEST_FAILED: foreign photo accepted';
  exception when others then
    if sqlerrm <> 'DOKE_FINANCE_SANDBOX_EVIDENCE_INVALID' then raise; end if;
  end;

  -- Approval with photo, undone afterwards so the same order can be contested.
  select sum(charged_amount_cents) into v_total from public.payments where order_id = v_order.id and status = 'held';
  begin
    perform public.execute_staging_finance_sandbox_internal(v_order.client_id, 'approve_order_completion',
      jsonb_build_object('orderId', v_order.id, 'expectedAmountCents', v_total, 'photoPath', v_photo));
    if (select evidence_path from public.order_completions where order_id = v_order.id) is distinct from v_photo then
      raise exception 'TEST_FAILED: photo not stored';
    end if;
    raise exception 'TEST_UNDO';
  exception when others then
    if sqlerrm <> 'TEST_UNDO' then raise; end if;
  end;

  for i in 1..2 loop
    v_result := public.execute_staging_finance_sandbox_internal(v_order.client_id, 'contest_order_completion', v_payload);
    if (v_result ->> 'updated')::boolean is distinct from (i = 1) then raise exception 'TEST_FAILED: repeat'; end if;
  end loop;

  if exists (select 1 from public.payment_disputes where order_id = v_order.id and transaction_id is null) then
    raise exception 'TEST_FAILED: dispute without transaction';
  end if;
  if (select status from public.orders where id = v_order.id) <> 'disputed' then raise exception 'TEST_FAILED: status'; end if;
  if exists (select 1 from public.payments where order_id = v_order.id and status <> 'held') then
    raise exception 'TEST_FAILED: money moved';
  end if;
  begin
    perform public.execute_staging_finance_sandbox_internal(v_order.client_id, 'approve_order_completion',
      jsonb_build_object('orderId', v_order.id, 'expectedAmountCents', v_total));
    raise exception 'TEST_FAILED: approved contested order';
  exception when others then
    if sqlerrm <> 'DOKE_FINANCE_SANDBOX_ORDER_NOT_IN_PROGRESS' then raise; end if;
  end;

  if has_table_privilege('authenticated', 'public.payment_disputes', 'insert')
     or exists (select 1 from pg_policies where schemaname = 'storage' and policyname like 'order_evidence%' and cmd in ('UPDATE', 'DELETE', 'ALL')) then
    raise exception 'TEST_FAILED: browser can change evidence';
  end if;
end;
$test$;

select 'evidence and contest validation passed' as result;

rollback;
