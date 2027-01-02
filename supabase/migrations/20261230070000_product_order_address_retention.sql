-- Endereço do cliente: quem vende só vê enquanto precisa dele.
-- Some 7 dias depois do recebimento (o mesmo prazo para informar um problema), salvo problema ainda aberto.
-- O CEP sai da leitura do pedido e passa a vir só da linha de endereço, que tem essa regra.
-- Coluna nova em product_orders precisa entrar no grant abaixo para a tela conseguir lê-la.
-- Reversão: voltar a política de 20261229950000 e "grant select on public.product_orders to authenticated".
begin;

alter policy product_order_addresses_read on public.product_order_addresses
  using (exists (select 1 from public.product_orders o where o.id = order_id
    and (o.buyer_id = (select auth.uid())
      or (o.seller_id = (select auth.uid()) and o.status = 'paid'
        and (o.received_at is null or o.received_at > now() - interval '7 days'
          or (o.refund_requested_at is not null and o.refund_declined_at is null)
          or (o.team_requested_at is not null and o.team_decided_at is null))))));

revoke select on public.product_orders from authenticated;
grant select (id, buyer_id, seller_id, method, status, items_cents, shipping_cents, district, city, state,
  cancelled_by, created_at, updated_at, paid_at, payment_method, received_at, refund_requested_at, refund_reason,
  refund_declined_at, refund_declined_reason, refunded_at, team_requested_at, team_decided_at, team_decision_reason,
  problem_photo, conversation_id) on public.product_orders to authenticated;

notify pgrst, 'reload schema';
commit;
