-- Aprovar só o visto e completo; tirar foto volta para a análise; perfil parado não edita nem vende. Termina em rollback.
begin;
do $$
declare
  v_seller uuid; v_admin uuid; v_buyer uuid; v_product uuid := gen_random_uuid(); v_media uuid := gen_random_uuid();
  v_variant uuid; v_extra uuid; v_seen timestamptz; n int;
begin
  select u.id into v_seller from public.users u join public.professional_profiles p on p.user_id = u.id
   where u.status = 'active' and p.setup_status = 'active' and u.role <> 'admin' limit 1;
  select u.id into v_admin from public.users u where u.role = 'admin' and u.status = 'active' limit 1;
  select u.id into v_buyer from public.users u where u.status = 'active' and u.role <> 'admin' and u.id <> v_seller
     and not exists (select 1 from public.cart_items c where c.user_id = u.id)
     and not exists (select 1 from public.product_orders o where o.buyer_id = u.id) limit 1;
  if v_seller is null or v_admin is null or v_buyer is null then raise exception 'faltam contas de teste'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.products (id, seller_id, category_id, name, description, city, state)
  values (v_product, v_seller, 'comidas', 'Bolo de teste', 'Bolo caseiro para o teste.', 'Salvador', 'BA');
  insert into public.product_variants (product_id, price_cents, stock) values (v_product, 3500, 5) returning id into v_variant;

  -- Sem foto não se aprova.
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  begin
    perform public.review_product(v_product, 'approved', null, (select updated_at from public.products where id = v_product));
    raise exception 'aprovou sem foto';
  exception when raise_exception then if sqlerrm <> 'DOKE_PRODUCT_INCOMPLETE' then raise; end if; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  insert into storage.objects (bucket_id, name, owner_id) values ('product-media', v_seller::text || '/' || v_media::text, v_seller::text);
  insert into public.product_media (id, product_id) values (v_media, v_product);
  select updated_at into v_seen from public.products where id = v_product;
  insert into public.product_variants (product_id, label, price_cents, stock) values (v_product, 'Grande', 5000, 2) returning id into v_extra;

  -- O que mudou depois de aberto não se aprova.
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  begin
    perform public.review_product(v_product, 'approved', null, v_seen);
    raise exception 'aprovou o que não foi visto';
  exception when raise_exception then if sqlerrm <> 'DOKE_PRODUCT_CHANGED' then raise; end if; end;
  perform public.review_product(v_product, 'approved', null, (select updated_at from public.products where id = v_product));

  -- Tirar uma opção mantém na loja; tirar a foto volta para a análise.
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  delete from public.product_variants where id = v_extra;
  select count(*) into n from public.products where id = v_product and review_status = 'approved';
  if n <> 1 then raise exception 'tirar opção mandou para análise'; end if;

  -- Perfil profissional parado: não muda preço, e ninguém consegue pedir.
  reset role;
  insert into public.cart_items (user_id, variant_id, quantity) values (v_buyer, v_variant, 1);
  update public.professional_profiles set setup_status = 'suspended' where user_id = v_seller;
  set local role authenticated;
  update public.product_variants set price_cents = 100 where id = v_variant;
  get diagnostics n = row_count; if n <> 0 then raise exception 'perfil parado mudou o preço'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  begin
    perform public.create_product_orders(jsonb_build_object('items', jsonb_build_array(jsonb_build_array(v_variant, 1, 3500)),
      'shipping', jsonb_build_object(v_seller::text, jsonb_build_array('pickup', 0))));
    raise exception 'pediu de quem está parado';
  exception when raise_exception then if sqlerrm <> 'DOKE_CART_UNAVAILABLE' then raise; end if; end;

  reset role;
  update public.professional_profiles set setup_status = 'active' where user_id = v_seller;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  delete from public.product_media where id = v_media;
  select count(*) into n from public.products where id = v_product and review_status = 'pending';
  if n <> 1 then raise exception 'tirar a foto não voltou para a análise'; end if;
  -- Apagar o produto inteiro continua funcionando com os gatilhos novos.
  delete from public.products where id = v_product;
  get diagnostics n = row_count; if n <> 1 then raise exception 'não apagou o produto'; end if;
  reset role;
  raise notice 'products review hardening: PASS';
end $$;
rollback;
