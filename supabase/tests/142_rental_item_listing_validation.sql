-- Anúncio de aluguel: qualquer conta ativa anuncia; não vira compra; vender segue restrito. Termina em rollback.
begin;
do $$
declare
  v_person uuid;
  v_other uuid;
  v_item uuid;
begin
  -- Uma pessoa sem perfil profissional e outra qualquer.
  select id into strict v_person from public.users u where u.status = 'active' and not public.can_sell_products(u.id)
    and u.role not in ('admin', 'moderator', 'support') order by id limit 1;
  select id into strict v_other from public.users where id <> v_person and status = 'active'
    and role not in ('admin', 'moderator', 'support') order by id limit 1;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_person, 'role', 'authenticated')::text, true);

  begin
    insert into public.products (seller_id, category_id, name, description, city, state)
    values (v_person, 'ferramentas', 'Venda sem perfil', 'Não pode ser vendida por esta conta.', 'Salvador', 'BA');
    raise exception 'Vendeu sem perfil profissional.';
  exception when insufficient_privilege then null; end;

  insert into public.products (seller_id, category_id, name, description, city, state, mode, rental_day_cents, rental_deposit_cents)
  values (v_person, 'ferramentas', 'Furadeira para alugar', 'Item usado só neste teste.', 'Salvador', 'BA', 'rent', 3500, 15000)
  returning id into v_item;

  begin
    insert into public.products (seller_id, category_id, name, description, city, state, mode, rental_day_cents)
    values (v_person, 'ferramentas', 'Sem caução', 'Item usado só neste teste.', 'Salvador', 'BA', 'rent', 3500);
    raise exception 'Aceitou aluguel sem caução.';
  exception when check_violation then null; end;

  begin
    insert into public.products (seller_id, category_id, name, description, city, state, mode, rental_day_cents,
      rental_deposit_cents, offers_delivery)
    values (v_person, 'ferramentas', 'Com entrega', 'Item usado só neste teste.', 'Salvador', 'BA', 'rent', 3500, 0, true);
    raise exception 'Aceitou aluguel com entrega.';
  exception when check_violation then null; end;

  begin
    insert into public.product_variants (product_id, label, price_cents, stock) values (v_item, 'Único', 500, 1);
    raise exception 'Item de aluguel ganhou variação e poderia ser comprado.';
  exception when insufficient_privilege then null; end;

  begin
    update public.products set mode = 'sale' where id = v_item;
    raise exception 'O tipo do anúncio foi trocado.';
  exception when insufficient_privilege then null; end;

  update public.products set rental_day_cents = 4000 where id = v_item;
  if not found then raise exception 'O dono não conseguiu mudar o preço.'; end if;

  -- Antes da revisão, só o dono vê.
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  if exists (select 1 from public.products where id = v_item) then raise exception 'Apareceu antes da revisão.'; end if;
  update public.products set rental_day_cents = 100 where id = v_item;
  if found then raise exception 'Outra pessoa mudou o preço.'; end if;

  reset role;
  update public.products set review_status = 'approved' where id = v_item;

  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  if not exists (select 1 from public.products where id = v_item and rental_day_cents = 4000) then
    raise exception 'O item aprovado não aparece para visitantes.';
  end if;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  if public.ask_product_question(v_item, 'Vem com as brocas?') is null then raise exception 'Pergunta não gravada.'; end if;

  reset role;
  update public.users set status = 'suspended' where id = v_person;
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  if exists (select 1 from public.products where id = v_item) then raise exception 'Conta suspensa segue anunciando.'; end if;
  reset role;
end $$;
rollback;
