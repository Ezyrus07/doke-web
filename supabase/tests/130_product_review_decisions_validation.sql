-- Requer um profissional vendedor ativo e um administrador ativo no banco de testes.
-- A fixture usa auth.uid() com RLS real e não retém dados.
begin;
do $$
declare
  v_seller uuid;
  v_admin uuid;
  v_product uuid := gen_random_uuid();
  v_name text := 'Produto de moderação ' || v_product;
  v_media uuid := gen_random_uuid();
  v_before timestamptz;
  v_after timestamptz;
  v_decision text;
  v_reason text := 'Motivo enviado para quem vende.';
begin
  select u.id into v_seller
    from public.users u join public.professional_profiles p on p.user_id = u.id
   where u.status = 'active' and p.setup_status = 'active' and u.role <> 'admin' limit 1;
  select id into v_admin from public.users where role = 'admin' and status = 'active' limit 1;
  if v_seller is null or v_admin is null then raise exception 'faltam contas de teste'; end if;

  if has_function_privilege('anon', 'public.review_product(uuid,text,text,timestamptz)', 'execute') then
    raise exception 'visitante tem permissão para executar a moderação';
  end if;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  insert into public.products (id, seller_id, category_id, name, description, city, state)
  values (v_product, v_seller, 'comidas', v_name, 'Produto para testar a revisão.', 'Salvador', 'BA');
  insert into storage.objects (bucket_id, name, owner_id)
  values ('product-media', v_seller::text || '/' || v_media::text, v_seller::text);
  insert into public.product_media (id, product_id) values (v_media, v_product);
  insert into public.product_variants (product_id, price_cents, stock) values (v_product, 3500, 3);
  select updated_at into strict v_before from public.products where id = v_product;

  begin
    perform public.review_product(v_product, 'approved', null, v_before);
    raise exception 'vendedor conseguiu moderar';
  exception when insufficient_privilege then
    if sqlerrm <> 'DOKE_PRODUCT_NOT_ALLOWED' then raise; end if;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform public.review_product(v_product, 'approved', null, v_before);
  select updated_at into strict v_after from public.products where id = v_product and review_status = 'approved';
  if v_after <= v_before then raise exception 'a decisão não avançou a versão'; end if;

  foreach v_decision in array array['approved', 'changes_requested', 'rejected', 'removed'] loop
    begin
      perform public.review_product(v_product, v_decision, v_reason, v_before);
      raise exception 'decisão desatualizada executada: %', v_decision;
    exception when raise_exception then
      if sqlerrm <> 'DOKE_PRODUCT_CHANGED' then raise; end if;
    end;
  end loop;
  begin
    perform public.review_product(v_product, 'rejected', v_reason, v_after);
    raise exception 'anúncio aprovado aceitou decisão de fila pendente';
  exception when raise_exception then
    if sqlerrm <> 'DOKE_PRODUCT_REVIEW_STATE' then raise; end if;
  end;
  perform public.review_product(v_product, 'removed', v_reason, v_after);
  if not exists (select 1 from public.products where id = v_product and review_status = 'removed' and updated_at > v_after) then
    raise exception 'a retirada válida não avançou o estado e a versão';
  end if;

  reset role;
  if (select count(*) from public.notifications where user_id = v_seller and type = 'product_review'
        and body like '"' || v_name || '"%') <> 2 then
    raise exception 'somente aprovação e retirada válidas devem notificar o vendedor';
  end if;
end $$;
rollback;
