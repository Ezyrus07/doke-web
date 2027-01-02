-- Participante não marca pedido concluído como disputado sem contestação. Tudo é desfeito no fim.
begin;
do $t$
declare o record;
begin
  select * into o from public.orders
    where status = 'completed' and not exists (select 1 from public.payment_disputes d where d.order_id = orders.id) limit 1;
  if o.id is null then raise exception 'sem pedido concluido para o teste'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', o.professional_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', o.professional_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;
  begin
    perform public.transition_order_status(o.id, 'completed', 'disputed');
    raise exception 'pedido virou disputado sem contestacao';
  exception when check_violation then
    if sqlerrm <> 'DOKE_ORDER_DISPUTE_REQUIRED' then raise; end if;
  end;
  reset role;
end $t$;
rollback;
