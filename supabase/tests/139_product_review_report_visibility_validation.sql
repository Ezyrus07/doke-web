-- Denúncia usa a publicação do catálogo, preservando o acesso do próprio vendedor. Termina em rollback.
begin;
do $$
declare
  v_seller uuid;
  v_author uuid;
  v_reporter uuid;
  v_product uuid;
  v_order uuid;
  v_review uuid;
begin
  select id into strict v_seller from public.users where public.can_sell_products(id)
    and role not in ('admin', 'moderator', 'support') order by id limit 1;
  select id into strict v_author from public.users where id <> v_seller and status = 'active'
    and role not in ('admin', 'moderator', 'support') order by id limit 1;
  select id into strict v_reporter from public.users where id not in (v_seller, v_author) and status = 'active'
    and role not in ('admin', 'moderator', 'support') order by id limit 1;

  insert into public.products (seller_id, category_id, name, description, city, state, offers_pickup, review_status)
  values (v_seller, 'comidas', 'Produto com avaliação', 'Produto usado só neste teste.', 'Salvador', 'BA', true, 'approved')
  returning id into v_product;
  insert into public.product_orders (buyer_id, seller_id, method, status, items_cents, shipping_cents, paid_at, received_at)
  values (v_author, v_seller, 'pickup', 'paid', 900, 0, now(), now()) returning id into v_order;
  insert into public.product_reviews (order_id, product_id, reviewer_id, rating)
  values (v_order, v_product, v_author, 4) returning id into v_review;

  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  if not exists (select 1 from public.product_reviews where id = v_review) then
    raise exception 'A avaliação publicada sumiu para visitantes.';
  end if;
  begin
    perform public.report_product_review(v_review, 'Motivo anônimo');
    raise exception 'Visitante denunciou.';
  exception when insufficient_privilege then null; end;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_author, 'role', 'authenticated')::text, true);
  begin
    perform public.report_product_review(v_review, 'Motivo do autor');
    raise exception 'O autor denunciou a própria avaliação.';
  exception when insufficient_privilege then
    if sqlerrm <> 'DOKE_REVIEW_NOT_AVAILABLE' then raise; end if;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_reporter, 'role', 'authenticated')::text, true);
  begin
    perform public.report_product_review(v_review, 'x');
    raise exception 'Aceitou motivo inválido.';
  exception when invalid_parameter_value then
    if sqlerrm <> 'DOKE_REASON_REQUIRED' then raise; end if;
  end;
  perform public.report_product_review(v_review, 'Motivo válido');
  perform public.report_product_review(v_review, 'Repetição');
  reset role;
  if (select count(*) from public.product_review_reports where review_id = v_review and reporter_id = v_reporter) <> 1 then
    raise exception 'A denúncia publicada não foi gravada exatamente uma vez.';
  end if;
  delete from public.product_review_reports where review_id = v_review;

  update public.products set paused = true where id = v_product;
  set local role authenticated;
  if exists (select 1 from public.product_reviews where id = v_review) then
    raise exception 'Mostrou a avaliação de produto pausado.';
  end if;
  begin
    perform public.report_product_review(v_review, 'Produto pausado');
    raise exception 'Terceiro denunciou produto pausado.';
  exception when insufficient_privilege then
    if sqlerrm <> 'DOKE_REVIEW_NOT_AVAILABLE' then raise; end if;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  perform public.report_product_review(v_review, 'Motivo do vendedor');

  reset role;
  if not exists (select 1 from public.product_review_reports where review_id = v_review and reporter_id = v_seller) then
    raise exception 'O vendedor não pôde denunciar a avaliação de seu produto pausado.';
  end if;
  update public.products set paused = false where id = v_product;
  insert into public.seller_suspensions (user_id) values (v_seller);
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_reporter, 'role', 'authenticated')::text, true);
  if exists (select 1 from public.product_reviews where id = v_review) then
    raise exception 'Mostrou a avaliação de vendedor suspenso.';
  end if;
  begin
    perform public.report_product_review(v_review, 'Vendedor suspenso');
    raise exception 'Terceiro denunciou produto de vendedor suspenso.';
  exception when insufficient_privilege then
    if sqlerrm <> 'DOKE_REVIEW_NOT_AVAILABLE' then raise; end if;
  end;
  reset role;
end $$;
rollback;
