-- Staging only. Needs three accepted unpaid orders with a conversation; rolls everything back.
begin;

do $test$
declare
  v_order public.orders%rowtype;
  v_admin uuid;
  v_dispute uuid;
  v_case record;
  v_reviewer uuid;
  v_used uuid[] := '{}';
  v_allowed boolean;
begin
  select id into v_admin from public.users where role = 'admin' and status = 'active' limit 1;
  if v_admin is null then raise exception 'TEST_FIXTURE: no admin'; end if;

  for v_case in select * from (values
    ('Serviço não realizado', null, false),
    ('O profissional não apareceu. Ninguém veio.', 'professional_absent', false),
    ('Serviço incompleto', null, true)
  ) as cases(reason, code, allowed) loop
    select o.* into v_order from public.orders o
    join public.conversations c on c.order_id = o.id
    where o.status = 'accepted' and not (o.id = any(v_used))
      and not exists (select 1 from public.payments p where p.order_id = o.id)
      and not exists (select 1 from public.order_charges h where h.order_id = o.id)
    limit 1;
    if v_order.id is null then raise exception 'TEST_FIXTURE: no accepted unpaid order'; end if;
    v_used := v_used || v_order.id;

    perform private.finance_sandbox_set_actor(v_order.professional_id);
    perform public.submit_order_quote_command(v_order.id, 'accepted', 20000, 'BRL', 'Teste', now() + interval '7 days');
    perform public.execute_staging_finance_sandbox_internal(v_order.client_id, 'pay_quote',
      jsonb_build_object('orderId', v_order.id, 'expectedAmountCents', 20000));
    perform public.execute_staging_finance_sandbox_internal(v_order.professional_id, 'request_order_completion',
      jsonb_build_object('orderId', v_order.id));
    perform public.execute_staging_finance_sandbox_internal(v_order.client_id, 'contest_order_completion',
      jsonb_build_object('orderId', v_order.id, 'reason', 'Outro motivo', 'description', 'Descrição do problema.'));
    -- The early report path stores its own text and code; set them as that path would.
    update public.payment_disputes set reason = v_case.reason, description = coalesce(v_case.code, description), created_at = now() - interval '49 hours'
    where order_id = v_order.id returning id into v_dispute;
    perform public.resolve_wallet_dispute_internal(v_admin, v_dispute::text, 'refund', 'Teste');

    -- The professional never reviews a refunded order; the client only for the allowed reasons.
    foreach v_reviewer in array array[v_order.professional_id, v_order.client_id] loop
      perform private.finance_sandbox_set_actor(v_reviewer);
      v_allowed := true;
      begin
        set local role authenticated;
        insert into public.reviews (order_id, reviewer_id, reviewed_user_id, rating, status)
        values (v_order.id, v_reviewer,
          case when v_reviewer = v_order.client_id then v_order.professional_id else v_order.client_id end,
          3, 'published');
      exception when insufficient_privilege then
        v_allowed := false;
      end;
      reset role;
      if v_allowed <> (v_case.allowed and v_reviewer = v_order.client_id) then
        raise exception 'TEST_FAILED: % allowed=%', v_case.reason, v_allowed;
      end if;
    end loop;
  end loop;
end;
$test$;

rollback;
