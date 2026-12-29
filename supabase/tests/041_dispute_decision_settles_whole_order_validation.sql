-- Staging only. Needs two accepted orders with a conversation and no payment; rolls everything back.
begin;

do $test$
declare
  v_order public.orders%rowtype;
  v_admin uuid;
  v_dispute uuid;
  v_before bigint;
  v_pending bigint;
  v_net bigint;
  v_result jsonb;
  v_charge jsonb;
  v_resolution text;
  v_refund boolean;
  v_used uuid[] := '{}';
begin
  select id into v_admin from public.users where role = 'admin' and status = 'active' limit 1;
  if v_admin is null then raise exception 'TEST_FIXTURE: no admin'; end if;

  foreach v_resolution in array array['release', 'refund'] loop
    v_refund := v_resolution = 'refund';
    select o.* into v_order from public.orders o
    join public.conversations c on c.order_id = o.id
    where o.status = 'accepted' and not (o.id = any(v_used))
      and not exists (select 1 from public.payments p where p.order_id = o.id)
      and not exists (select 1 from public.order_charges h where h.order_id = o.id)
    limit 1;
    if v_order.id is null then raise exception 'TEST_FIXTURE: no accepted unpaid order'; end if;
    v_used := v_used || v_order.id;
    select coalesce(max(balance_cents), 0), coalesce(max(pending_cents), 0) into v_before, v_pending
    from public.wallets where user_id = v_order.professional_id;

    perform private.finance_sandbox_set_actor(v_order.professional_id);
    perform public.submit_order_quote_command(v_order.id, 'accepted', 20000, 'BRL', 'Teste', now() + interval '7 days');
    perform public.execute_staging_finance_sandbox_internal(v_order.client_id, 'pay_quote',
      jsonb_build_object('orderId', v_order.id, 'expectedAmountCents', 20000));
    v_charge := public.execute_staging_finance_sandbox_internal(v_order.professional_id, 'create_charge',
      jsonb_build_object('orderId', v_order.id, 'amountCents', 5000));
    perform public.execute_staging_finance_sandbox_internal(v_order.client_id, 'pay_charge',
      jsonb_build_object('chargeId', v_charge #>> '{charge,id}', 'expectedAmountCents', 5000));
    perform public.execute_staging_finance_sandbox_internal(v_order.professional_id, 'request_order_completion',
      jsonb_build_object('orderId', v_order.id));
    perform public.execute_staging_finance_sandbox_internal(v_order.client_id, 'contest_order_completion',
      jsonb_build_object('orderId', v_order.id, 'reason', 'Serviço não realizado', 'description', 'Descrição do problema.'));
    select id into v_dispute from public.payment_disputes where order_id = v_order.id;
    select sum(net_amount_cents) into v_net from public.transactions where order_id = v_order.id;

    -- Without permission: neither side of the order decides.
    foreach v_charge in array array[to_jsonb(v_order.client_id), to_jsonb(v_order.professional_id)] loop
      begin
        perform public.resolve_wallet_dispute_internal((v_charge #>> '{}')::uuid, v_dispute::text, v_resolution, 'x');
        raise exception 'TEST_FAILED: participant decided';
      exception when others then
        if sqlerrm <> 'DOKE_FINANCIAL_ROLE_REQUIRED' then raise; end if;
      end;
    end loop;

    begin
      perform public.resolve_wallet_dispute_internal(v_admin, v_dispute::text, 'metade', 'x');
      raise exception 'TEST_FAILED: invalid resolution accepted';
    exception when others then
      if sqlerrm <> 'DOKE_DISPUTE_RESOLUTION_INVALID' then raise; end if;
    end;

    v_result := public.resolve_wallet_dispute_internal(v_admin, v_dispute::text, v_resolution, 'teste');
    if (v_result ->> 'updated')::boolean is not true then raise exception 'TEST_FAILED: not decided'; end if;
    v_result := public.resolve_wallet_dispute_internal(v_admin, v_dispute::text, v_resolution, 'teste');
    if (v_result ->> 'updated')::boolean is not false then raise exception 'TEST_FAILED: decided twice'; end if;

    if (select status from public.orders where id = v_order.id)
        <> (case when v_refund then 'cancelled' else 'completed' end) then
      raise exception 'TEST_FAILED: order left %', (select status from public.orders where id = v_order.id);
    end if;
    if (select count(*) from public.payments where order_id = v_order.id
        and status = (case when v_refund then 'refunded' else 'released' end)) <> 2 then
      raise exception 'TEST_FAILED: payment left behind';
    end if;
    if (select balance_cents from public.wallets where user_id = v_order.professional_id)
          <> v_before + (case when v_refund then 0 else v_net end)
       or (select pending_cents from public.wallets where user_id = v_order.professional_id) <> v_pending then
      raise exception 'TEST_FAILED: wallet';
    end if;

    -- Both sides hear about it once, even after the repeated call.
    if (select count(*) from public.messages m join public.conversations c on c.id = m.conversation_id
        where c.order_id = v_order.id and m.message_type = 'dispute_decision') <> 1 then
      raise exception 'TEST_FAILED: decision message';
    end if;
    if (select count(*) from public.notifications where event_key like 'dispute_resolved:' || v_dispute::text || ':%') <> 2 then
      raise exception 'TEST_FAILED: decision notifications';
    end if;

    -- The client reviews only when the order was completed.
    perform private.finance_sandbox_set_actor(v_order.client_id);
    set local role authenticated;
    begin
      insert into public.reviews(order_id, reviewer_id, reviewed_user_id, rating, status)
      values (v_order.id, v_order.client_id, v_order.professional_id, 5, 'published');
      if v_refund then raise exception 'TEST_FAILED: reviewed a refunded order'; end if;
    exception when insufficient_privilege then
      if not v_refund then raise; end if;
    end;
    reset role;
  end loop;

  if has_function_privilege('authenticated', 'public.resolve_wallet_dispute_internal(uuid,text,text,text)', 'execute')
     or has_function_privilege('service_role', 'private.settle_wallet_dispute(uuid,text,text,text)', 'execute') then
    raise exception 'TEST_FAILED: privileges';
  end if;
end;
$test$;

select 'dispute decision validation passed' as result;

rollback;
