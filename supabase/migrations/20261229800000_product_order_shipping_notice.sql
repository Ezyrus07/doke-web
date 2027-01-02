-- Kontrat — Produtos: quem compra é avisado quando o frete é informado ou muda.
-- O aviso nasce no banco, junto com o valor gravado; a tela não grava nada.
-- Só quem vende grava o frete (set_product_order_shipping); a função do aviso não é chamável por ninguém.
-- Reversão: drop trigger product_order_shipping_notice on public.product_orders;
--           drop function private.notify_product_order_shipping();
begin;

create function private.notify_product_order_shipping() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_name text;
begin
  select '@' || username into v_name from public.user_profiles where user_id = new.seller_id and username <> '';
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (new.buyer_id, new.seller_id, 'product_order', 'system',
          case when old.shipping_cents is null then 'Frete informado' else 'O frete mudou' end,
          coalesce(v_name, 'Quem vende') || case when new.shipping_cents = 0 then ' marcou frete grátis no seu pedido.'
            else ' informou o frete: R$ ' || replace(to_char(new.shipping_cents / 100.0, 'FM999990.00'), '.', ',') || '.' end,
          'produtos.html?ver=pedidos', 'Ver pedido');
  return null;
end $$;
revoke all on function private.notify_product_order_shipping() from public, anon, authenticated;

create trigger product_order_shipping_notice after update of shipping_cents on public.product_orders
  for each row when (new.shipping_cents is not null and new.shipping_cents is distinct from old.shipping_cents)
  execute function private.notify_product_order_shipping();

commit;
