-- O reembolso repõe até o teto da variante e registra, por pedido, as unidades que ficaram fora de venda.
-- Reversão: restaurar private.refund_product_order (20261229995000). Preserve os registros de excedente.
begin;

create table private.product_refund_stock_excess (
  order_id uuid not null references public.product_orders(id) on delete cascade,
  -- Guarda a identificação histórica mesmo se a variante for excluída.
  variant_id uuid not null,
  quantity bigint not null check (quantity > 0),
  primary key (order_id, variant_id)
);

-- Registro interno, sem política de leitura ou escrita para o navegador.
alter table private.product_refund_stock_excess enable row level security;
revoke all on private.product_refund_stock_excess from public, anon, authenticated;

create or replace function private.refund_product_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_item record;
  v_stock integer;
  v_restock integer;
begin
  -- Quem vende e a equipe passam pelas RPCs públicas, que travam e validam o pedido.
  -- Reponha só o que não chegou e trave as variantes na mesma ordem do pagamento.
  for v_item in
    select i.variant_id, sum(i.quantity) as quantity
      from public.product_order_items i join public.product_orders o on o.id = i.order_id
     where o.id = p_order_id and o.received_at is null and i.variant_id is not null
     group by i.variant_id order by i.variant_id
  loop
    select v.stock into v_stock from public.product_variants v
     where v.id = v_item.variant_id for no key update;
    if not found then continue; end if;

    v_restock := least(100000 - v_stock, v_item.quantity);
    if v_restock > 0 then
      update public.product_variants set stock = v_stock + v_restock where id = v_item.variant_id;
    end if;
    if v_item.quantity > v_restock then
      insert into private.product_refund_stock_excess (order_id, variant_id, quantity)
      values (p_order_id, v_item.variant_id, v_item.quantity - v_restock);
    end if;
  end loop;
  update public.product_orders set status = 'refunded', refunded_at = now(), updated_at = now() where id = p_order_id;
end $$;

revoke all on function private.refund_product_order(uuid) from public, anon, authenticated;

commit;
