-- Rodar depois da migration 20261230040000. Tudo dentro de uma transação desfeita no fim.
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

  -- Desconto: quem vende define; acima de 90% é recusado.
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  update public.products set discount_percent = 10 where id = v_product;
  begin
    update public.products set discount_percent = 95 where id = v_product;
    raise exception 'desconto acima do limite foi aceito';
  exception when check_violation then null;
  end;
  begin
    update public.products set review_reason = 'eu mesmo escrevo' where id = v_product;
    raise exception 'dono gravou o motivo';
  exception when insufficient_privilege then null;
  end;

  -- Admin pede ajustes: motivo obrigatório.
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  begin
    perform public.review_product(v_product, 'changes_requested', 'curto');
    raise exception 'ajuste sem motivo foi aceito';
  exception when invalid_parameter_value then null;
  end;
  perform public.review_product(v_product, 'changes_requested', 'Troque a primeira foto por uma real.',
    (select updated_at from public.products where id = v_product));

  -- Sem permissão: outra pessoa não reenvia nem vê o motivo.
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  begin
    perform public.resubmit_product(v_product);
    raise exception 'terceiro reenviou';
  exception when insufficient_privilege then null;
  end;
  select count(*) into v_n from public.products where id = v_product;
  if v_n <> 0 then raise exception 'produto em ajustes visivel a terceiro'; end if;

  -- Quem vende lê o motivo e reenvia.
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  select count(*) into v_n from public.products where id = v_product and review_reason like 'Troque%';
  if v_n <> 1 then raise exception 'dono nao ve o motivo'; end if;
  perform public.resubmit_product(v_product);
  select count(*) into v_n from public.products where id = v_product and review_status = 'pending';
  if v_n <> 1 then raise exception 'nao voltou para analise'; end if;

  -- Admin aprova: o motivo some e todos veem.
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform public.review_product(v_product, 'approved', null, (select updated_at from public.products where id = v_product));
  reset role;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  select count(*) into v_n from public.products where id = v_product and review_reason is null and discount_percent = 10;
  if v_n <> 1 then raise exception 'visitante nao ve o desconto do produto aprovado'; end if;
  reset role;

  -- Preço e desconto mantêm aprovado.
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.product_variants set price_cents = 4000 where product_id = v_product;
  update public.products set discount_percent = 20 where id = v_product;
  select count(*) into v_n from public.products where id = v_product and review_status = 'approved';
  if v_n <> 1 then raise exception 'preco ou desconto mandou para revisao'; end if;
  reset role;
end $$;
rollback;
