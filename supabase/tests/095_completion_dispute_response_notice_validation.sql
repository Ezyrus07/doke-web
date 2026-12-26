-- Requires a local paid order with a contested completion and a sandbox response.
begin;

do $test$
declare
  v_dispute public.payment_disputes;
  v_notice public.notifications;
  v_retry jsonb;
begin
  select d.* into strict v_dispute
  from public.payment_disputes d
  join public.order_completions c on c.order_id = d.order_id
  where c.status = 'contested' and d.status = 'responded'
  order by d.response_at desc nulls last, d.id
  limit 1;

  set local role service_role;
  v_retry := public.execute_staging_finance_sandbox_internal(
    v_dispute.professional_id, 'respond_contest',
    jsonb_build_object('orderId', v_dispute.order_id, 'response', v_dispute.professional_response)
  );
  reset role;

  if (v_retry->>'updated')::boolean is distinct from false then
    raise exception 'O reenvio não deve processar a resposta novamente';
  end if;

  select n.* into strict v_notice from public.notifications n
  where n.order_id = v_dispute.order_id
    and n.type in ('contest_responded', 'order_dispute_response');

  if v_notice.type <> 'contest_responded'
     or v_notice.user_id is distinct from v_dispute.client_id
     or coalesce(v_notice.target_url, v_notice.data->>'targetUrl') is distinct from
       ('mensagens.html?order=' || v_dispute.order_id) then
    raise exception 'O aviso da resposta contém tipo, destinatário ou link incorreto';
  end if;

  if (select status from public.orders where id = v_dispute.order_id) <> 'disputed'
     or not exists (select 1 from public.payments where id = v_dispute.payment_id and status = 'held') then
    raise exception 'A resposta deve manter a contestação e o pagamento retido';
  end if;
end;
$test$;

rollback;
