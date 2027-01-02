-- Carrinho e endereço: cada um só enxerga o seu; só entra o que está à venda. Termina em rollback.
begin;
do $$
declare v_seller uuid; v_buyer uuid; v_variant uuid; n int;
begin
  select p.seller_id, v.id into v_seller, v_variant from public.products p join public.product_variants v on v.product_id = p.id
   where p.review_status = 'approved' and not p.paused limit 1;
  if v_variant is null then raise exception 'precisa de um produto aprovado'; end if;
  select u.id into v_buyer from public.users u where u.id <> v_seller and u.status = 'active'
    and not exists (select 1 from public.cart_items c where c.user_id = u.id) limit 1;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  insert into public.cart_items (variant_id, quantity) values (v_variant, 2);
  select count(*) into n from public.cart_items; if n <> 1 then raise exception 'comprador não vê o próprio item'; end if;
  begin
    insert into public.cart_items (user_id, variant_id) values (v_seller, v_variant);
    raise exception 'colocou no carrinho de outra pessoa';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  select count(*) into n from public.cart_items; if n <> 0 then raise exception 'quem vende enxergou o carrinho alheio'; end if;
  update public.cart_items set quantity = 9 where user_id = v_buyer; get diagnostics n = row_count; if n <> 0 then raise exception 'mudou carrinho alheio'; end if;
  begin
    insert into public.cart_items (variant_id) values (v_variant);
    raise exception 'comprou o próprio produto';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  insert into public.delivery_addresses (recipient, postal_code, street, number, district, city, state)
  values ('Pessoa Teste', '41810000', 'Rua das Flores', '10', 'Pituba', 'Salvador', 'BA')
  on conflict (user_id) do update set number = excluded.number;
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  select count(*) into n from public.delivery_addresses where user_id = v_buyer; if n <> 0 then raise exception 'endereço alheio visível'; end if;

  set local role anon;
  begin
    select count(*) into n from public.cart_items;
    raise exception 'visitante leu o carrinho';
  exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'cart and address: PASS';
end $$;
rollback;
