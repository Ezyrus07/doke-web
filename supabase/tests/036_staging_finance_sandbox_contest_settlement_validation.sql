-- Staging only. Rewinds one paid order to "in progress" inside the transaction and rolls back.
begin;

do $test$
declare
  v_order public.orders%rowtype;
  v_outsider uuid;
  v_actor uuid;
  v_total bigint;
  v_net bigint;
  v_before bigint;
  v_result jsonb;
begin
  select o.* into v_order from public.orders o
  join public.conversations c on c.order_id = o.id
  where exists (select 1 from public.payments p where p.order_id = o.id and p.status in ('held', 'released'))
  limit 1;
  if v_order.id is null then raise exception 'TEST_FIXTURE: no paid order'; end if;

  set local session_replication_role = replica;
  update public.orders set status = 'in_progress' where id = v_order.id;
  update public.payments set status = 'held', escrow_status = 'held', released_at = null where order_id = v_order.id;
  update public.transactions set status = 'held', release_status = 'em_garantia' where order_id = v_order.id;
  update public.order_charges set status = 'cancelled' where order_id = v_order.id and status = 'sent';
  delete from public.order_completions where order_id = v_order.id;
  delete from public.payment_disputes where order_id = v_order.id;
  set local session_replication_role = origin;

  select id into v_outsider from public.users
  where status = 'active' and id not in (v_order.client_id, v_order.professional_id) limit 1;
  select sum(charged_amount_cents) into v_total from public.payments where order_id = v_order.id and status = 'held';

  perform public.execute_staging_finance_sandbox_internal(
    v_order.professional_id, 'request_order_completion', jsonb_build_object('orderId', v_order.id));
  perform public.execute_staging_finance_sandbox_internal(v_order.client_id, 'contest_order_completion',
    jsonb_build_object('orderId', v_order.id, 'reason', 'Outro motivo', 'description', 'Descrição do problema.'));

  foreach v_actor in array array[v_order.client_id, v_outsider] loop
    begin
      perform public.execute_staging_finance_sandbox_internal(v_actor, 'respond_contest',
        jsonb_build_object('orderId', v_order.id, 'response', 'Resposta indevida aqui.'));
      raise exception 'TEST_FAILED: non-professional answered';
    exception when others then
      if sqlerrm <> 'DOKE_FINANCE_SANDBOX_PROFESSIONAL_REQUIRED' then raise; end if;
    end;
  end loop;

  begin
    perform public.execute_staging_finance_sandbox_internal(v_order.professional_id, 'respond_contest',
      jsonb_build_object('orderId', v_order.id, 'response', 'curta'));
    raise exception 'TEST_FAILED: short answer accepted';
  exception when others then
    if sqlerrm <> 'DOKE_FINANCE_SANDBOX_CONTEST_INVALID' then raise; end if;
  end;

  for i in 1..2 loop
    v_result := public.execute_staging_finance_sandbox_internal(v_order.professional_id, 'respond_contest',
      jsonb_build_object('orderId', v_order.id, 'response', 'Fiz tudo o que foi combinado.'));
    if (v_result ->> 'updated')::boolean is distinct from (i = 1) then raise exception 'TEST_FAILED: repeat answer'; end if;
  end loop;

  foreach v_actor in array array[v_order.professional_id, v_outsider] loop
    begin
      perform public.execute_staging_finance_sandbox_internal(v_actor, 'withdraw_contest',
        jsonb_build_object('orderId', v_order.id, 'expectedAmountCents', v_total));
      raise exception 'TEST_FAILED: non-client released';
    exception when others then
      if sqlerrm <> 'DOKE_FINANCE_SANDBOX_CLIENT_REQUIRED' then raise; end if;
    end;
  end loop;

  begin
    perform public.execute_staging_finance_sandbox_internal(v_order.client_id, 'withdraw_contest',
      jsonb_build_object('orderId', v_order.id, 'expectedAmountCents', v_total + 1));
    raise exception 'TEST_FAILED: wrong total';
  exception when others then
    if sqlerrm <> 'DOKE_FINANCE_SANDBOX_QUOTE_CHANGED' then raise; end if;
  end;

  select coalesce(sum(net_amount_cents), 0) into v_net from public.transactions where order_id = v_order.id and status = 'held';
  select balance_cents into v_before from public.wallets where user_id = v_order.professional_id;
  for i in 1..2 loop
    v_result := public.execute_staging_finance_sandbox_internal(v_order.client_id, 'withdraw_contest',
      jsonb_build_object('orderId', v_order.id, 'expectedAmountCents', v_total));
    if (v_result ->> 'updated')::boolean is distinct from (i = 1) then raise exception 'TEST_FAILED: repeat release'; end if;
  end loop;

  if (select status from public.orders where id = v_order.id) <> 'completed' then raise exception 'TEST_FAILED: status'; end if;
  if exists (select 1 from public.payments where order_id = v_order.id and status <> 'released') then
    raise exception 'TEST_FAILED: payment left held';
  end if;
  if (select balance_cents from public.wallets where user_id = v_order.professional_id) <> v_before + v_net then
    raise exception 'TEST_FAILED: wallet balance';
  end if;
  -- The client withdrawing the contest is not a Kontrat decision.
  if exists (select 1 from public.messages m join public.conversations c on c.id = m.conversation_id
      where c.order_id = v_order.id and m.message_type = 'dispute_decision') then
    raise exception 'TEST_FAILED: withdrawal announced as a decision';
  end if;
end;
$test$;

select 'contest settlement validation passed' as result;

rollback;
