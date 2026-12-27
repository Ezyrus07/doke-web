-- Rodar depois das migrations 20261228100000 e 20261228110000. Tudo dentro de uma transação desfeita no fim.
begin;
do $$
declare
  v_seller uuid; v_other uuid; v_admin uuid; v_product uuid := gen_random_uuid(); v_n int;
  v_media uuid := gen_random_uuid();
begin
  select u.id into v_seller from public.users u join public.professional_profiles p on p.user_id = u.id
   where u.status = 'active' and p.setup_status = 'active' and u.role <> 'admin' limit 1;
  select u.id into v_other from public.users u where u.status = 'active' and u.role <> 'admin' and u.id <> v_seller
     and not exists (select 1 from public.professional_profiles p where p.user_id = u.id and p.setup_status = 'active') limit 1;
  select u.id into v_admin from public.users u where u.role = 'admin' and u.status = 'active' limit 1;
  if v_seller is null or v_other is null or v_admin is null then raise exception 'faltam contas de teste'; end if;

  -- Sucesso: o profissional publica; fica em revisão.
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.products (id, seller_id, category_id, name, description, city, state)
  values (v_product, v_seller, 'comidas', 'Bolo de teste', 'Bolo caseiro para o teste.', 'Salvador', 'BA');
  insert into public.product_variants (product_id, price_cents, stock) values (v_product, 3500, 5);

  -- Foto: só entra depois do arquivo enviado para a pasta do dono.
  begin
    insert into public.product_media (id, product_id) values (v_media, v_product);
    raise exception 'foto sem arquivo foi aceita';
  exception when insufficient_privilege then null;
  end;
  insert into storage.objects (bucket_id, name, owner_id) values ('product-media', v_seller::text || '/' || v_media::text, v_seller::text);
  insert into public.product_media (id, product_id) values (v_media, v_product);

  -- Erro: não dá para aprovar o próprio produto.
  begin
    update public.products set review_status = 'approved' where id = v_product;
    raise exception 'dono conseguiu aprovar';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.review_product(v_product, 'approved');
    raise exception 'dono conseguiu revisar';
  exception when insufficient_privilege then null;
  end;

  -- Sem permissão: outra pessoa não vê, não altera e não publica.
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  select count(*) into v_n from public.products where id = v_product;
  if v_n <> 0 then raise exception 'produto em revisao visivel a terceiro'; end if;
  update public.product_variants set price_cents = 100 where product_id = v_product;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'terceiro mudou o preco'; end if;
  begin
    insert into public.products (seller_id, category_id, name, description, city, state)
    values (v_other, 'comidas', 'Sem perfil', 'Não deveria publicar.', 'Salvador', 'BA');
    raise exception 'sem perfil profissional conseguiu publicar';
  exception when insufficient_privilege then null;
  end;

  -- Admin aprova; aí todos veem.
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform public.review_product(v_product, 'approved', null, (select updated_at from public.products where id = v_product));
  reset role;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  select count(*) into v_n from public.product_variants where product_id = v_product;
  if v_n <> 1 then raise exception 'visitante nao ve produto aprovado'; end if;
  reset role;

  -- Mudar o preço mantém aprovado; mudar o nome volta para revisão.
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.product_variants set price_cents = 4000 where product_id = v_product;
  select count(*) into v_n from public.products where id = v_product and review_status = 'approved';
  if v_n <> 1 then raise exception 'preco mandou para revisao'; end if;
  update public.products set name = 'Bolo de teste novo' where id = v_product;
  select count(*) into v_n from public.products where id = v_product and review_status = 'pending';
  if v_n <> 1 then raise exception 'mudar o nome nao voltou para revisao'; end if;
  reset role;
end $$;
rollback;
