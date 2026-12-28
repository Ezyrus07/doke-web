-- Run on the isolated test database with an active seller and a second active
-- account. Privileged inventory deltas model payment and refund independently
-- of the sandbox toggle. All changes are rolled back.
begin;
do $$
declare
  v_seller uuid;
  v_other uuid;
  v_product uuid := gen_random_uuid();
  v_variant uuid;
  v_stock integer;
  v_price integer;
begin
  select u.id into v_seller
  from public.users u
  join public.professional_profiles pp on pp.user_id = u.id
  where u.status = 'active' and pp.setup_status = 'active' and u.role <> 'admin'
  limit 1;
  select u.id into v_other from public.users u
  where u.status = 'active' and u.id <> v_seller and u.role <> 'admin' limit 1;
  if v_seller is null or v_other is null then raise exception 'faltam contas de teste'; end if;

  if has_function_privilege('anon', 'public.set_product_variant_stock(uuid,integer,integer)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.set_product_variant_stock(uuid,integer,integer)', 'EXECUTE')
     or has_column_privilege('authenticated', 'public.product_variants', 'stock', 'UPDATE') then
    raise exception 'permissões do estoque incorretas';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.products (id, seller_id, category_id, name, description, city, state)
  values (v_product, v_seller, 'comidas', 'Bolo para estoque', 'Bolo caseiro da validação.', 'Salvador', 'BA');
  insert into public.product_variants (product_id, price_cents, stock)
  values (v_product, 3500, 10) returning id into v_variant;

  reset role;
  update public.product_variants set stock = stock - 2 where id = v_variant;
  set local role authenticated;
  update public.product_variants set price_cents = 4000 where id = v_variant;
  select stock, price_cents into v_stock, v_price from public.product_variants where id = v_variant;
  if (v_stock, v_price) is distinct from (8, 4000) then raise exception 'preço apagou débito'; end if;

  begin
    perform public.set_product_variant_stock(v_variant, 10, 12);
    raise exception 'quantidade obsoleta foi aceita';
  exception when raise_exception then
    if sqlerrm <> 'DOKE_STOCK_CHANGED' then raise; end if;
  end;
  begin
    perform public.set_product_variant_stock(v_variant, 8, -1);
    raise exception 'quantidade inválida foi aceita';
  exception when invalid_parameter_value then
    if sqlerrm <> 'DOKE_STOCK_INVALID' then raise; end if;
  end;

  perform public.set_product_variant_stock(v_variant, 8, 12);
  reset role;
  update public.product_variants set stock = stock + 2 where id = v_variant;
  set local role authenticated;
  select stock into v_stock from public.product_variants where id = v_variant;
  if v_stock is distinct from 14 then raise exception 'reposição não foi preservada'; end if;

  begin
    update public.product_variants set stock = 18 where id = v_variant;
    raise exception 'atualização direta foi aceita';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  begin
    perform public.set_product_variant_stock(v_variant, 14, 30);
    raise exception 'outra conta alterou estoque';
  exception when insufficient_privilege then
    if sqlerrm <> 'DOKE_PRODUCT_NOT_ALLOWED' then raise; end if;
  end;

  reset role;
  select stock into v_stock from public.product_variants where id = v_variant;
  if v_stock is distinct from 14 then raise exception 'tentativa indevida alterou estoque'; end if;
  raise notice 'product inventory: PASS';
end $$;
rollback;
