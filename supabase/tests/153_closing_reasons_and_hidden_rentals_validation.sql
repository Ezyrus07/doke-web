-- Motivo ao recusar e cancelar (aluguel e produto), aviso à outra pessoa e tirar o cartão encerrado da própria
-- lista. Termina em rollback.
begin;
do $$
declare
  v_owner uuid; v_ana uuid; v_bia uuid; v_item uuid; v_id uuid; v_other uuid; v_order uuid; v_text text; v_count integer;
  v_day date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select id into strict v_owner from public.users u where u.status = 'active' and not private.is_suspended(u.id)
    and u.role not in ('admin', 'moderator', 'support') order by id limit 1;
  select id into strict v_ana from public.users u where u.status = 'active' and not private.is_suspended(u.id)
    and u.role not in ('admin', 'moderator', 'support') and id <> v_owner order by id limit 1;
  select id into strict v_bia from public.users u where u.status = 'active' and not private.is_suspended(u.id)
    and u.role not in ('admin', 'moderator', 'support') and id not in (v_owner, v_ana) order by id limit 1;

  insert into public.products (seller_id, category_id, name, description, city, state, mode, rental_day_cents, rental_deposit_cents)
  values (v_owner, 'ferramentas', 'Furadeira do teste', 'Item usado só neste teste.', 'Salvador', 'BA', 'rent', 3500, 15000)
  returning id into v_item;
  update public.products set review_status = 'approved' where id = v_item;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  v_id := public.request_rental(v_item, v_day + 3, v_day + 4);
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.decide_rental(v_id, false, '  Item com defeito  ');
  select close_reason into v_text from public.rental_requests where id = v_id;
  if v_text is distinct from 'Item com defeito' then raise exception 'Motivo da recusa não gravado: %', v_text; end if;
  reset role;
  select count(*) into v_count from public.notifications where user_id = v_ana and title = 'Aluguel recusado' and body like '%Motivo: Item com defeito';
  if v_count <> 1 then raise exception 'Aviso sem o motivo.'; end if;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  v_other := public.request_rental(v_item, v_day + 6, v_day + 7);
  begin
    perform public.hide_rental(v_other);
    raise exception 'Tirou da lista um pedido em andamento.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;
  perform public.cancel_rental(v_other);
  if (select close_reason from public.rental_requests where id = v_other) is not null then raise exception 'Motivo inventado.'; end if;

  perform public.hide_rental(v_id);
  select count(*) into v_count from public.rental_hidden;
  if v_count <> 1 then raise exception 'Não guardou o que foi tirado.'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.rental_hidden;
  if v_count <> 0 then raise exception 'Uma pessoa vê a lista da outra.'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_bia, 'role', 'authenticated')::text, true);
  begin
    perform public.hide_rental(v_id);
    raise exception 'Outra pessoa tirou.';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.rental_hidden (rental_id, user_id, state) values (v_id, v_bia, 'declined');
    raise exception 'Gravou direto na tabela.';
  exception when insufficient_privilege then null; end;

  -- Produto: o motivo fica no pedido e a outra pessoa é avisada.
  reset role;
  insert into public.product_orders (buyer_id, seller_id, method, status, items_cents, shipping_cents)
    values (v_ana, v_owner, 'pickup', 'awaiting_payment', 900, 0) returning id into v_order;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.cancel_product_order(v_order, 'Sem estoque');
  -- A tela precisa conseguir ler o motivo.
  perform 1 from public.product_orders where id = v_order and cancel_reason = 'Sem estoque';
  reset role;
  if (select cancel_reason from public.product_orders where id = v_order) is distinct from 'Sem estoque' then
    raise exception 'Motivo do produto não gravado.'; end if;
  select count(*) into v_count from public.notifications where user_id = v_ana and title = 'Pedido cancelado' and body like '%Motivo: Sem estoque';
  if v_count <> 1 then raise exception 'Cancelar produto não avisou.'; end if;
  if has_function_privilege('anon', 'public.hide_rental(uuid)', 'execute')
     or has_function_privilege('anon', 'public.decide_rental(uuid, boolean, text)', 'execute')
     or has_function_privilege('anon', 'public.cancel_rental(uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.cancel_product_order(uuid, text)', 'execute') then
    raise exception 'Visitante pode executar.'; end if;
end $$;
select 'ok' as resultado;
rollback;
