-- Staging only. Aceitar, não aceitar, prazo de 48h e serviço não realizado. Precisa de pedidos aceitos sem pagamento; desfaz tudo.
begin;

do $test$
declare
  v_order public.orders%rowtype;
  v_admin uuid;
  v_outsider uuid;
  v_actor uuid;
  v_dispute uuid;
  v_before bigint;
  v_pending bigint;
  v_result jsonb;
  v_case text;
  v_used uuid[] := '{}';
begin
  select id into v_admin from public.users where role = 'admin' and status = 'active' limit 1;
  if v_admin is null then raise exception 'TEST_FIXTURE: no admin'; end if;

  foreach v_case in array array['aceita', 'recusa', 'silencio', 'nao_feito', 'nao_apareceu'] loop
    select o.* into v_order from public.orders o
    join public.conversations c on c.order_id = o.id
    where o.status = 'accepted' and not (o.id = any(v_used))
      and not exists (select 1 from public.payments p where p.order_id = o.id)
      and not exists (select 1 from public.order_charges h where h.order_id = o.id)
    limit 1;
    if v_order.id is null then raise exception 'TEST_FIXTURE: faltam pedidos aceitos sem pagamento (%)', v_case; end if;
    v_used := v_used || v_order.id;
    select id into v_outsider from public.users
    where status = 'active' and role <> 'admin' and id not in (v_order.client_id, v_order.professional_id) limit 1;
    select coalesce(max(balance_cents), 0), coalesce(max(pending_cents), 0) into v_before, v_pending
    from public.wallets where user_id = v_order.professional_id;

    perform private.finance_sandbox_set_actor(v_order.professional_id);
    perform public.submit_order_quote_command(v_order.id, 'accepted', 20000, 'BRL', 'Teste', now() + interval '7 days');
    perform public.execute_staging_finance_sandbox_internal(v_order.client_id, 'pay_quote',
      jsonb_build_object('orderId', v_order.id, 'expectedAmountCents', 20000));
    perform public.execute_staging_finance_sandbox_internal(v_order.professional_id, 'request_order_completion',
      jsonb_build_object('orderId', v_order.id));
    perform public.execute_staging_finance_sandbox_internal(v_order.client_id, 'contest_order_completion',
      jsonb_build_object('orderId', v_order.id, 'description', 'Descrição do problema.',
        'reason', case when v_case = 'nao_feito' then 'Serviço não realizado' else 'Serviço incompleto' end));
    select id into v_dispute from public.payment_disputes where order_id = v_order.id;
    if v_case = 'nao_apareceu' then
      update public.payment_disputes set reason = 'O profissional não apareceu.', description = 'professional_absent' where id = v_dispute;
    end if;

    -- Quem contratou e quem é de fora não aceitam no lugar do profissional.
    foreach v_actor in array array[v_order.client_id, v_outsider] loop
      begin
        perform public.execute_staging_finance_sandbox_internal(v_actor, 'accept_contest', jsonb_build_object('orderId', v_order.id));
        raise exception 'TEST_FAILED: outra pessoa aceitou';
      exception when others then
        if sqlerrm <> 'DOKE_FINANCE_SANDBOX_PROFESSIONAL_REQUIRED' then raise; end if;
      end;
    end loop;

    -- A equipe espera o profissional, menos quando o serviço não foi feito.
    if v_case not in ('nao_feito', 'nao_apareceu') then
      begin
        perform public.resolve_wallet_dispute_internal(v_admin, v_dispute::text, 'release', 'x');
        raise exception 'TEST_FAILED: equipe decidiu antes da hora';
      exception when others then
        if sqlerrm <> 'DOKE_DISPUTE_WAITING_PROFESSIONAL' then raise; end if;
      end;
    end if;

    if v_case = 'aceita' then
      for i in 1..2 loop
        v_result := public.execute_staging_finance_sandbox_internal(v_order.professional_id, 'accept_contest',
          jsonb_build_object('orderId', v_order.id));
        if (v_result ->> 'updated')::boolean is distinct from (i = 1) then raise exception 'TEST_FAILED: aceitou duas vezes'; end if;
      end loop;
      if (select status from public.orders where id = v_order.id) <> 'cancelled' then raise exception 'TEST_FAILED: pedido não encerrou'; end if;
      if exists (select 1 from public.payments where order_id = v_order.id and status <> 'refunded') then raise exception 'TEST_FAILED: dinheiro não voltou'; end if;
      if (select balance_cents from public.wallets where user_id = v_order.professional_id) <> v_before
         or (select pending_cents from public.wallets where user_id = v_order.professional_id) <> v_pending then
        raise exception 'TEST_FAILED: carteira';
      end if;
      if exists (select 1 from public.messages m join public.conversations c on c.id = m.conversation_id
          where c.order_id = v_order.id and m.message_type = 'dispute_decision') then
        raise exception 'TEST_FAILED: apareceu como decisão da equipe';
      end if;
    else
      if v_case = 'recusa' then
        perform public.execute_staging_finance_sandbox_internal(v_order.professional_id, 'respond_contest',
          jsonb_build_object('orderId', v_order.id, 'response', 'Fiz tudo o que foi combinado.'));
        begin
          perform public.execute_staging_finance_sandbox_internal(v_order.professional_id, 'accept_contest',
            jsonb_build_object('orderId', v_order.id));
          raise exception 'TEST_FAILED: aceitou depois de responder';
        exception when others then
          if sqlerrm <> 'DOKE_FINANCE_SANDBOX_CONTEST_NOT_OPEN' then raise; end if;
        end;
      elsif v_case = 'silencio' then
        update public.payment_disputes set created_at = now() - interval '49 hours' where id = v_dispute;
      end if;
      v_result := public.resolve_wallet_dispute_internal(v_admin, v_dispute::text, 'release', 'teste');
      if (v_result ->> 'updated')::boolean is not true then raise exception 'TEST_FAILED: equipe não decidiu'; end if;
    end if;
  end loop;

  if has_function_privilege('authenticated', 'private.finance_sandbox_accept_contest(uuid,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'private.require_dispute_settler(uuid,text,text)', 'execute')
     or has_function_privilege('authenticated', 'public.execute_staging_finance_sandbox_internal(uuid,text,jsonb)', 'execute')
     or has_function_privilege('service_role', 'private.project_and_settle_wallet_dispute(uuid,text,text,text)', 'execute') then
    raise exception 'TEST_FAILED: privileges';
  end if;
end;
$test$;

select 'service contest answer validation passed' as result;

rollback;
