-- Preço por semana e por mês: conta, limites e valor gravado no pedido. Termina em rollback.
begin;
do $$
declare
  v_owner uuid; v_ana uuid; v_item uuid; v_id uuid; v_case record;
  v_day date := (now() at time zone 'America/Sao_Paulo')::date + 10;
begin
  -- Dia 35, semana 180, mês 500.
  for v_case in select * from (values (1, 3500), (5, 17500), (6, 18000), (7, 18000), (9, 25000), (14, 36000), (20, 50000), (30, 50000)) as c(days, expected) loop
    if private.rental_price(v_case.days, 3500, 18000, 50000) <> v_case.expected then
      raise exception 'Conta errada para % dias: %', v_case.days, private.rental_price(v_case.days, 3500, 18000, 50000); end if;
  end loop;
  if private.rental_price(10, 3500, null, null) <> 35000 then raise exception 'Sem semana e mês, vale a diária.'; end if;

  select id into strict v_owner from public.users u where u.status = 'active' and not private.is_suspended(u.id)
    and u.role not in ('admin', 'moderator', 'support') order by id limit 1;
  select id into strict v_ana from public.users u where u.status = 'active' and not private.is_suspended(u.id)
    and u.role not in ('admin', 'moderator', 'support') and id <> v_owner order by id limit 1;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  begin
    insert into public.products (seller_id, category_id, name, description, city, state, mode, rental_day_cents, rental_deposit_cents, rental_week_cents)
    values (v_owner, 'ferramentas', 'Semana cara demais', 'Item usado só neste teste.', 'Salvador', 'BA', 'rent', 3500, 0, 30000);
    raise exception 'Semana mais cara que sete diárias.';
  exception when check_violation then null; end;
  insert into public.products (seller_id, category_id, name, description, city, state, mode, rental_day_cents, rental_deposit_cents, rental_week_cents, rental_month_cents)
  values (v_owner, 'ferramentas', 'Item com semana', 'Item usado só neste teste.', 'Salvador', 'BA', 'rent', 3500, 15000, 18000, 50000)
  returning id into v_item;
  reset role;
  update public.products set review_status = 'approved' where id = v_item;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  v_id := public.request_rental(v_item, v_day, v_day + 9);
  if (select rent_cents from public.rental_requests where id = v_id) <> 25000 then
    raise exception 'O pedido não usou o preço da semana.'; end if;
end $$;
select 'ok' as resultado;
rollback;
