-- Staging only. Uses one order in progress with a held payment and rolls everything back.
begin;

do $test$
declare
  v_order public.orders%rowtype;
  v_outsider uuid;
  v_actor uuid;
  v_total bigint;
  v_before bigint;
  v_net bigint;
  v_result jsonb;
begin
  select o.* into v_order
  from public.orders o
  join public.conversations c on c.order_id = o.id
  where o.status = 'in_progress'
    and exists (select 1 from public.payments p where p.order_id = o.id and p.status = 'held')
  limit 1;
  if v_order.id is null then raise exception 'TEST_FIXTURE: no paid order in progress'; end if;
  update public.order_charges set status = 'cancelled' where order_id = v_order.id and status = 'sent';

  select id into v_outsider from public.users
  where status = 'active' and id not in (v_order.client_id, v_order.professional_id) limit 1;

  -- Shortcut closed: neither side finishes the order directly.
  foreach v_actor in array array[v_order.client_id, v_order.professional_id] loop
    perform private.finance_sandbox_set_actor(v_actor);
    begin
      perform public.transition_order_status(v_order.id, 'in_progress', 'completed', 'complete', null);
      raise exception 'TEST_FAILED: completed without approval';
    exception when others then
      if sqlerrm <> 'DOKE_ORDER_APPROVAL_REQUIRED' then raise; end if;
    end;
  end loop;

  -- A paid order cannot be cancelled by either side.
  foreach v_actor in array array[v_order.client_id, v_order.professional_id] loop
    perform private.finance_sandbox_set_actor(v_actor);
    begin
      perform public.transition_order_status(v_order.id, 'in_progress', 'cancelled', 'cancel', null);
      raise exception 'TEST_FAILED: paid order cancelled';
    exception when others then
      if sqlerrm <> 'DOKE_ORDER_PAYMENT_HELD' then raise; end if;
    end;
  end loop;

  -- Without permission: client and third account cannot request.
  foreach v_actor in array array[v_order.client_id, v_outsider] loop
    begin
      perform public.execute_staging_finance_sandbox_internal(
        v_actor, 'request_order_completion', jsonb_build_object('orderId', v_order.id));
      raise exception 'TEST_FAILED: non-professional requested';
    exception when others then
      if sqlerrm <> 'DOKE_FINANCE_SANDBOX_PROFESSIONAL_REQUIRED' then raise; end if;
    end;
  end loop;

  -- Error: nothing to approve yet.
  begin
    perform public.execute_staging_finance_sandbox_internal(
      v_order.client_id, 'approve_order_completion', jsonb_build_object('orderId', v_order.id));
    raise exception 'TEST_FAILED: approved without request';
  exception when others then
    if sqlerrm <> 'DOKE_FINANCE_SANDBOX_COMPLETION_NOT_REQUESTED' then raise; end if;
  end;

  -- An open charge blocks the request.
  perform public.execute_staging_finance_sandbox_internal(
    v_order.professional_id, 'create_charge', jsonb_build_object('orderId', v_order.id, 'amountCents', 5000));
  begin
    perform public.execute_staging_finance_sandbox_internal(
      v_order.professional_id, 'request_order_completion', jsonb_build_object('orderId', v_order.id));
    raise exception 'TEST_FAILED: requested with open charge';
  exception when others then
    if sqlerrm <> 'DOKE_FINANCE_SANDBOX_CHARGE_OPEN' then raise; end if;
  end;
  perform public.execute_staging_finance_sandbox_internal(
    v_order.client_id, 'pay_charge', jsonb_build_object(
      'chargeId', (select id from public.order_charges where order_id = v_order.id and status = 'sent'),
      'expectedAmountCents', 5000));

  v_result := public.execute_staging_finance_sandbox_internal(
    v_order.professional_id, 'request_order_completion', jsonb_build_object('orderId', v_order.id));
  if (v_result ->> 'updated')::boolean is not true then raise exception 'TEST_FAILED: not requested'; end if;

  -- A removed notice can be sent again.
  update public.messages set status = 'removed'
  where id = (v_result -> 'completion' ->> 'message_id')::uuid;
  v_result := public.execute_staging_finance_sandbox_internal(
    v_order.professional_id, 'request_order_completion', jsonb_build_object('orderId', v_order.id));
  if (v_result ->> 'updated')::boolean is not true or not exists (
    select 1 from public.messages m
    where m.id = (v_result -> 'completion' ->> 'message_id')::uuid and m.status = 'sent'
  ) then raise exception 'TEST_FAILED: notice not sent again'; end if;

  begin
    perform public.execute_staging_finance_sandbox_internal(
      v_order.professional_id, 'create_charge', jsonb_build_object('orderId', v_order.id, 'amountCents', 5000));
    raise exception 'TEST_FAILED: charged after completion';
  exception when others then
    if sqlerrm <> 'DOKE_FINANCE_SANDBOX_COMPLETION_REQUESTED' then raise; end if;
  end;

  select sum(charged_amount_cents) into v_total from public.payments where order_id = v_order.id and status = 'held';
  select coalesce(sum(net_amount_cents), 0) into v_net from public.transactions
  where order_id = v_order.id and status in ('held', 'pending');
  select balance_cents into v_before from public.wallets where user_id = v_order.professional_id;

  foreach v_actor in array array[v_order.professional_id, v_outsider] loop
    begin
      perform public.execute_staging_finance_sandbox_internal(
        v_actor, 'approve_order_completion',
        jsonb_build_object('orderId', v_order.id, 'expectedAmountCents', v_total));
      raise exception 'TEST_FAILED: non-client approved';
    exception when others then
      if sqlerrm <> 'DOKE_FINANCE_SANDBOX_CLIENT_REQUIRED' then raise; end if;
    end;
  end loop;

  begin
    perform public.execute_staging_finance_sandbox_internal(
      v_order.client_id, 'approve_order_completion',
      jsonb_build_object('orderId', v_order.id, 'expectedAmountCents', v_total - 1));
    raise exception 'TEST_FAILED: wrong total accepted';
  exception when others then
    if sqlerrm <> 'DOKE_FINANCE_SANDBOX_QUOTE_CHANGED' then raise; end if;
  end;

  -- Success: everything is released once.
  for i in 1..2 loop
    v_result := public.execute_staging_finance_sandbox_internal(
      v_order.client_id, 'approve_order_completion',
      jsonb_build_object('orderId', v_order.id, 'expectedAmountCents', v_total));
    if (v_result ->> 'updated')::boolean is distinct from (i = 1) then raise exception 'TEST_FAILED: repeat'; end if;
  end loop;

  if exists (select 1 from public.payments where order_id = v_order.id and status <> 'released') then
    raise exception 'TEST_FAILED: payment left held';
  end if;
  if (select status from public.orders where id = v_order.id) <> 'completed' then
    raise exception 'TEST_FAILED: order not completed';
  end if;
  if (select balance_cents from public.wallets where user_id = v_order.professional_id) <> v_before + v_net then
    raise exception 'TEST_FAILED: wallet balance';
  end if;
  if has_table_privilege('authenticated', 'public.order_completions', 'insert')
     or has_table_privilege('authenticated', 'public.order_completions', 'update') then
    raise exception 'TEST_FAILED: table privileges';
  end if;
end;
$test$;

select 'order completion validation passed' as result;

rollback;
