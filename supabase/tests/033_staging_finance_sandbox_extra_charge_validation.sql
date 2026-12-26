-- Staging only. Uses one existing order in progress and rolls everything back.
begin;

do $test$
declare
  v_order public.orders%rowtype;
  v_outsider uuid;
  v_actor uuid;
  v_charge uuid;
  v_result jsonb;
  v_payments integer;
begin
  select o.* into v_order
  from public.orders o
  join public.conversations c on c.order_id = o.id
  where o.status = 'in_progress'
    and not exists (select 1 from public.order_charges c2 where c2.order_id = o.id and c2.status = 'sent')
  limit 1;
  if v_order.id is null then raise exception 'TEST_FIXTURE: no order in progress'; end if;

  select id into v_outsider from public.users
  where status = 'active' and id not in (v_order.client_id, v_order.professional_id) limit 1;
  select count(*) into v_payments from public.payments where order_id = v_order.id;

  -- Without permission: the client and a third account cannot charge.
  foreach v_actor in array array[v_order.client_id, v_outsider] loop
    begin
      perform public.execute_staging_finance_sandbox_internal(
        v_actor, 'create_charge', jsonb_build_object('orderId', v_order.id, 'amountCents', 5000));
      raise exception 'TEST_FAILED: non-professional charged';
    exception when others then
      if sqlerrm <> 'DOKE_FINANCE_SANDBOX_PROFESSIONAL_REQUIRED' then raise; end if;
    end;
  end loop;

  -- Error: invalid amount.
  begin
    perform public.execute_staging_finance_sandbox_internal(
      v_order.professional_id, 'create_charge', jsonb_build_object('orderId', v_order.id, 'amountCents', 0));
    raise exception 'TEST_FAILED: zero accepted';
  exception when others then
    if sqlerrm <> 'DOKE_FINANCE_SANDBOX_AMOUNT_INVALID' then raise; end if;
  end;

  begin
    perform public.execute_staging_finance_sandbox_internal(
      v_order.professional_id, 'create_charge',
      jsonb_build_object('orderId', v_order.id, 'amountCents', 5000, 'installments', 12));
    raise exception 'TEST_FAILED: installments accepted';
  exception when others then
    if sqlerrm <> 'DOKE_FINANCE_SANDBOX_INSTALLMENTS_INVALID' then raise; end if;
  end;

  -- Success: two charges, one after the other is paid.
  for i in 1..2 loop
    v_result := public.execute_staging_finance_sandbox_internal(
      v_order.professional_id, 'create_charge',
      jsonb_build_object('orderId', v_order.id, 'amountCents', 5000, 'description', 'Material', 'installments', 3));
    if (v_result #>> '{charge,installments}') <> '3' then raise exception 'TEST_FAILED: installments lost'; end if;
    v_charge := (v_result #>> '{charge,id}')::uuid;
    if not exists (select 1 from public.messages where id = v_charge and message_type = 'extra_charge'
        and sender_id = v_order.professional_id and body = 'Cobrança enviada: R$ 50,00 - Material') then
      raise exception 'TEST_FAILED: charge message missing';
    end if;

    begin
      perform public.execute_staging_finance_sandbox_internal(
        v_order.professional_id, 'create_charge', jsonb_build_object('orderId', v_order.id, 'amountCents', 5000));
      raise exception 'TEST_FAILED: second open charge';
    exception when others then
      if sqlerrm <> 'DOKE_FINANCE_SANDBOX_CHARGE_OPEN' then raise; end if;
    end;

    begin
      perform public.execute_staging_finance_sandbox_internal(
        v_order.professional_id, 'pay_charge',
        jsonb_build_object('chargeId', v_charge, 'expectedAmountCents', 5000));
      raise exception 'TEST_FAILED: professional paid';
    exception when others then
      if sqlerrm <> 'DOKE_FINANCE_SANDBOX_CLIENT_REQUIRED' then raise; end if;
    end;

    v_result := public.execute_staging_finance_sandbox_internal(
      v_order.client_id, 'pay_charge',
      jsonb_build_object('chargeId', v_charge, 'expectedAmountCents', 5000));
    if (v_result ->> 'updated')::boolean is not true then raise exception 'TEST_FAILED: not paid'; end if;
    v_result := public.execute_staging_finance_sandbox_internal(
      v_order.client_id, 'pay_charge', jsonb_build_object('chargeId', v_charge, 'expectedAmountCents', 5000));
    if (v_result ->> 'updated')::boolean is not false then raise exception 'TEST_FAILED: paid twice'; end if;
  end loop;

  -- A removed charge message frees the order for a new charge and cannot be paid.
  v_result := public.execute_staging_finance_sandbox_internal(
    v_order.professional_id, 'create_charge', jsonb_build_object('orderId', v_order.id, 'amountCents', 5000));
  v_charge := (v_result #>> '{charge,id}')::uuid;
  update public.messages set status = 'removed', body = '' where id = v_charge;
  begin
    perform public.execute_staging_finance_sandbox_internal(
      v_order.client_id, 'pay_charge', jsonb_build_object('chargeId', v_charge, 'expectedAmountCents', 5000));
    raise exception 'TEST_FAILED: removed charge paid';
  exception when others then
    if sqlerrm <> 'DOKE_FINANCE_SANDBOX_CHARGE_NOT_FOUND' then raise; end if;
  end;
  perform public.execute_staging_finance_sandbox_internal(
    v_order.professional_id, 'create_charge', jsonb_build_object('orderId', v_order.id, 'amountCents', 5000));

  if (select count(*) from public.payments where order_id = v_order.id and status = 'held') < v_payments + 2 then
    raise exception 'TEST_FAILED: payments missing';
  end if;
  if (select status from public.orders where id = v_order.id) <> 'in_progress' then
    raise exception 'TEST_FAILED: order status changed';
  end if;
  if has_table_privilege('authenticated', 'public.order_charges', 'insert')
     or has_table_privilege('authenticated', 'public.order_charges', 'update')
     or has_table_privilege('anon', 'public.order_charges', 'select') then
    raise exception 'TEST_FAILED: table privileges';
  end if;
end;
$test$;

-- Without permission: a third account reads no charge.
select set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
set local role authenticated;
do $rls$
begin
  if exists (select 1 from public.order_charges) then raise exception 'TEST_FAILED: rls'; end if;
end;
$rls$;
reset role;

select 'extra charge validation passed' as result;

rollback;
