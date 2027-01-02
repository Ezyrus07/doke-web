-- Requires one paid, in-progress order with no dispute or completion request.
begin;

do $test$
declare
  v_order public.orders;
  v_payment uuid;
  v_transaction uuid;
  v_args jsonb;
  v_result jsonb;
begin
  select o.* into strict v_order
    from public.orders o
   where o.status = 'in_progress'
     and exists (select 1 from public.payments p where p.order_id = o.id and p.status = 'held')
     and not exists (select 1 from public.order_completions c where c.order_id = o.id)
     and not exists (select 1 from public.payment_disputes d where d.order_id = o.id)
   order by o.id limit 1;

  select p.id, t.id into strict v_payment, v_transaction
    from public.payments p
    join public.transactions t on t.payment_id = p.id and t.order_id = p.order_id
   where p.order_id = v_order.id and p.status = 'held' and p.escrow_status = 'held'
   order by p.created_at desc, p.id limit 1;

  v_args := jsonb_build_object(
    'p_order_external_id', v_order.id, 'p_payment_external_id', v_payment,
    'p_transaction_external_id', v_transaction, 'p_reason', 'Serviço não realizado'
  );

  set local role service_role;
  v_result := public.execute_self_service_operation_internal(v_order.client_id, 'open_wallet_dispute', v_args);
  if v_result ->> 'created' is distinct from 'true' then
    raise exception 'A primeira chamada deve abrir a contestação';
  end if;
  v_result := public.execute_self_service_operation_internal(v_order.client_id, 'open_wallet_dispute', v_args);
  if v_result ->> 'created' is distinct from 'false' then
    raise exception 'A segunda chamada deve reutilizar a contestação';
  end if;
  reset role;

  if (select status from public.orders where id = v_order.id) is distinct from 'disputed'
      or (select status from public.payments where id = v_payment) is distinct from 'held'
      or (select count(*) from public.payment_disputes where order_id = v_order.id) <> 1 then
    raise exception 'Pedido, pagamento e contestação divergiram';
  end if;
end;
$test$;

rollback;
