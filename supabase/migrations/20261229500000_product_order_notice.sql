-- Kontrat — Produtos: quem vende é avisado de cada pedido novo.
-- O aviso nasce no banco, junto com o pedido; a tela não grava nada.
-- Reversão: drop trigger product_order_notice on public.product_orders; drop function private.notify_product_order();
begin;

create function private.notify_product_order() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_name text;
begin
  select '@' || username into v_name from public.user_profiles where user_id = new.buyer_id and username <> '';
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (new.seller_id, new.buyer_id, 'product_order', 'system', 'Pedido novo',
          coalesce(v_name, 'Um cliente') || case when new.method = 'pickup'
            then ' fez um pedido e vai retirar.' else ' fez um pedido. Informe o frete.' end,
          'produtos.html?ver=pedidos&aba=vendas', 'Ver pedido');
  return null;
end $$;
revoke all on function private.notify_product_order() from public, anon, authenticated;

create trigger product_order_notice after insert on public.product_orders
  for each row execute function private.notify_product_order();

commit;
