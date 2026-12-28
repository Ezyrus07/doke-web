-- Projeção pública, histórico privado e leitura de mídia. Termina em rollback.
begin;
do $$
declare
  v_seller uuid;
  v_buyer uuid;
  v_other uuid;
  v_product uuid;
  v_order uuid;
  v_review uuid;
  v_photo_path text;
  v_photo uuid := gen_random_uuid();
begin
  select u.id into v_seller
  from public.users u
  join public.professional_profiles pp on pp.user_id = u.id
  where u.status = 'active' and pp.setup_status = 'active' and u.role not in ('admin', 'moderator', 'support')
  order by u.id limit 1;
  select u.id into v_buyer from public.users u
  where u.id <> v_seller and u.status = 'active' and u.role not in ('admin', 'moderator', 'support')
  order by u.id limit 1;
  select u.id into v_other from public.users u
  where u.id not in (v_seller, v_buyer) and u.status = 'active' and u.role not in ('admin', 'moderator', 'support')
  order by u.id limit 1;
  if v_seller is null or v_buyer is null or v_other is null then
    raise exception 'Este teste exige um vendedor ativo e duas pessoas de teste diferentes.';
  end if;

  insert into public.products (seller_id, category_id, name, description, city, state, offers_pickup)
  values (v_seller, 'comidas', 'Avaliação sem vínculo público', 'Produto usado só neste teste.', 'Salvador', 'BA', true)
  returning id into v_product;
  insert into public.product_variants (product_id, price_cents, stock)
  values (v_product, 900, 5);
  update public.products set review_status = 'approved' where id = v_product;
  insert into public.product_orders (buyer_id, seller_id, method, status, items_cents, shipping_cents, paid_at, received_at)
  values (v_buyer, v_seller, 'pickup', 'paid', 900, 0, now(), now()) returning id into v_order;
  v_photo_path := v_buyer::text || '/' || v_photo::text;
  insert into storage.objects (bucket_id, name) values ('product-review-media', v_photo_path);
  insert into public.product_reviews (order_id, product_id, reviewer_id, rating, comment, photos)
  values (v_order, v_product, v_buyer, 4, 'Chegou bem.', array[v_photo]) returning id into v_review;

  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  if not exists (select 1 from public.product_reviews where id = v_review and rating = 4 and comment = 'Chegou bem.')
     or not exists (select 1 from storage.objects where bucket_id = 'product-review-media' and name = v_photo_path) then
    raise exception 'O visitante deixou de ver a avaliação publicada ou a foto.';
  end if;
  begin
    perform order_id from public.product_reviews where id = v_review;
    raise exception 'O visitante viu o vínculo privado do pedido.';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.list_my_product_order_reviews(array[v_order]);
    raise exception 'O visitante chamou a consulta privada de pedidos.';
  exception when insufficient_privilege then null;
  end;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.list_my_product_order_reviews(array[v_order]) r
                 where r.order_id = v_order and r.product_id = v_product and r.rating = 4) then
    raise exception 'O histórico do comprador deixou de mostrar a avaliação.';
  end if;
  begin
    perform public.list_my_product_order_reviews(null);
    raise exception 'A consulta aceitou um argumento nulo.';
  exception when invalid_parameter_value then
    if sqlerrm <> 'DOKE_ORDER_IDS_REQUIRED' then raise; end if;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  if exists (select 1 from public.list_my_product_order_reviews(array[v_order])) then
    raise exception 'Outra pessoa recebeu o vínculo privado do pedido.';
  end if;
  begin
    perform order_id from public.product_reviews where id = v_review;
    raise exception 'Outra pessoa leu o vínculo privado na tabela.';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  if exists (select 1 from public.list_my_product_order_reviews(array[v_order])) then
    raise exception 'O vendedor recebeu o vínculo na consulta privada do comprador.';
  end if;
  reset role;

  -- Simula o mesmo estado produzido por resolver uma denúncia ocultando a avaliação.
  update public.product_reviews set removed_at = now() where id = v_review;
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  if exists (select 1 from public.product_reviews where id = v_review)
     or exists (select 1 from storage.objects where bucket_id = 'product-review-media' and name = v_photo_path) then
    raise exception 'Uma avaliação ocultada ou sua foto continuou pública.';
  end if;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.list_my_product_order_reviews(array[v_order])) then
    raise exception 'A avaliação ocultada sumiu do histórico privado do comprador.';
  end if;
  reset role;
end;
$$;
rollback;
