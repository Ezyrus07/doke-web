-- Staging only. Uses one existing quoted order and rolls everything back.
begin;

do $test$
declare
  v_order public.orders%rowtype;
  v_amount integer;
  v_outsider uuid;
  v_result jsonb;
  v_actor uuid;
begin
  select o.* into v_order
  from public.orders o
  join public.budgets b on b.order_id = o.id and b.status = 'sent'
  where o.status = 'quoted' and (b.valid_until is null or b.valid_until > now())
  limit 1;
  if v_order.id is null then raise exception 'TEST_FIXTURE: no quoted order with a sent budget'; end if;

  select amount_cents into v_amount from public.budgets
  where order_id = v_order.id order by created_at desc limit 1;

  select id into v_outsider from public.users
  where status = 'active' and id not in (v_order.client_id, v_order.professional_id) limit 1;
  if v_outsider is null then raise exception 'TEST_FIXTURE: no third account'; end if;

  -- Without permission: the professional and a third account cannot pay.
  foreach v_actor in array array[v_order.professional_id, v_outsider] loop
    begin
      perform public.execute_staging_finance_sandbox_internal(
        v_actor, 'pay_quote', jsonb_build_object('orderId', v_order.id));
      raise exception 'TEST_FAILED: non-client paid';
    exception when others then
      if sqlerrm <> 'DOKE_FINANCE_SANDBOX_CLIENT_REQUIRED' then raise; end if;
    end;
  end loop;

  -- Error: unknown order.
  begin
    perform public.execute_staging_finance_sandbox_internal(
      v_order.client_id, 'pay_quote', jsonb_build_object('orderId', gen_random_uuid()));
    raise exception 'TEST_FAILED: unknown order accepted';
  exception when others then
    if sqlerrm <> 'DOKE_FINANCE_SANDBOX_ORDER_NOT_FOUND' then raise; end if;
  end;

  -- Error: the amount shown to the client differs from the stored quote.
  begin
    perform public.execute_staging_finance_sandbox_internal(
      v_order.client_id, 'pay_quote', jsonb_build_object('orderId', v_order.id, 'expectedAmountCents', 1));
    raise exception 'TEST_FAILED: different amount accepted';
  exception when others then
    if sqlerrm <> 'DOKE_FINANCE_SANDBOX_QUOTE_CHANGED' then raise; end if;
  end;

  -- Error: a method outside the allowed list.
  begin
    perform public.execute_staging_finance_sandbox_internal(
      v_order.client_id, 'pay_quote',
      jsonb_build_object('orderId', v_order.id, 'expectedAmountCents', v_amount, 'method', 'saldo'));
    raise exception 'TEST_FAILED: unknown method accepted';
  exception when others then
    if sqlerrm <> 'DOKE_FINANCE_SANDBOX_PAYLOAD_INVALID' then raise; end if;
  end;

  -- Success: forged charge amounts in the payload are ignored.
  v_result := public.execute_staging_finance_sandbox_internal(
    v_order.client_id, 'pay_quote',
    jsonb_build_object('orderId', v_order.id, 'expectedAmountCents', v_amount, 'grossAmountCents', 1, 'chargedAmountCents', 1, 'method', 'credit_card'));

  if (v_result ->> 'updated')::boolean is not true then raise exception 'TEST_FAILED: not updated'; end if;
  if (select count(*) from public.payments
      where order_id = v_order.id and status = 'held' and charged_amount_cents = v_amount) <> 1 then
    raise exception 'TEST_FAILED: payment not held with the budget amount';
  end if;
  if (select status from public.orders where id = v_order.id) <> 'in_progress' then
    raise exception 'TEST_FAILED: order not in progress';
  end if;
  if (select status from public.budgets where order_id = v_order.id order by created_at desc limit 1) <> 'accepted' then
    raise exception 'TEST_FAILED: budget not accepted';
  end if;
  if (select count(*) from public.wallet_receivables where order_id = v_order.id) <> 1 then
    raise exception 'TEST_FAILED: receivable missing';
  end if;

  if (select method from public.payments where order_id = v_order.id) <> 'sandbox_credit_card' then
    raise exception 'TEST_FAILED: chosen method not recorded';
  end if;

  -- Idempotency: paying again changes nothing.
  v_result := public.execute_staging_finance_sandbox_internal(
    v_order.client_id, 'pay_quote', jsonb_build_object('orderId', v_order.id));
  if (v_result ->> 'updated')::boolean is not false
     or (select count(*) from public.payments where order_id = v_order.id) <> 1 then
    raise exception 'TEST_FAILED: second payment created';
  end if;

  if has_function_privilege('authenticated',
       'public.execute_staging_finance_sandbox_internal(uuid, text, jsonb)', 'execute') then
    raise exception 'TEST_FAILED: browser role can execute the dispatcher';
  end if;
end;
$test$;

select 'payment method validation passed' as result;

rollback;
