-- A decisão da equipe encerra a exceção de acesso ao endereço.
-- Reversão: restaurar apenas a cláusula USING de 20261230070000.
begin;

alter policy product_order_addresses_read on public.product_order_addresses
  using (exists (
    select 1 from public.product_orders o
    where o.id = product_order_addresses.order_id
      and (
        o.buyer_id = (select auth.uid())
        or (
          o.seller_id = (select auth.uid()) and o.status = 'paid'
          and (
            o.received_at is null
            or o.received_at > now() - interval '7 days'
            or (
              o.team_decided_at is null
              and (
                (o.refund_requested_at is not null and o.refund_declined_at is null)
                or o.team_requested_at is not null
              )
            )
          )
        )
      )
  ));

commit;
