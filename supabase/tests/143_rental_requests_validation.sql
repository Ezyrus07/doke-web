-- Pedido de aluguel: sucesso, datas em conflito, erros e quem não tem permissão. Termina em rollback.
begin;
do $$
declare
  v_owner uuid; v_ana uuid; v_bia uuid; v_item uuid; v_first uuid; v_second uuid; v_count integer;
  v_day date := (now() at time zone 'America/Sao_Paulo')::date + 10;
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
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  begin
    perform public.request_rental(v_item, v_day, v_day + 2);
    raise exception 'O dono alugou o próprio item.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_NOT_AVAILABLE' then raise; end if; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  begin
    perform public.request_rental(v_item, v_day, v_day);
    raise exception 'Aceitou datas sem nenhuma diária.';
  exception when invalid_parameter_value then null; end;
  begin
    insert into public.rental_requests (product_id, renter_id, owner_id, item_name, starts_on, ends_on, day_cents, deposit_cents, status)
    values (v_item, v_ana, v_owner, 'Direto', v_day, v_day + 1, 1, 0, 'accepted');
    raise exception 'Gravou direto na tabela.';
  exception when insufficient_privilege then null; end;
  v_first := public.request_rental(v_item, v_day, v_day + 2);
  if not exists (select 1 from public.rental_requests where id = v_first and day_cents = 3500 and deposit_cents = 15000 and status = 'requested') then
    raise exception 'O pedido não copiou o preço do anúncio.'; end if;
  begin
    perform public.request_rental(v_item, v_day + 20, v_day + 21);
    raise exception 'Dois pedidos esperando da mesma pessoa.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_ALREADY_ASKED' then raise; end if; end;
  begin
    perform public.decide_rental(v_first, true);
    raise exception 'Quem pediu aceitou o próprio pedido.';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_bia, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.rental_requests where id = v_first;
  if v_count <> 0 then raise exception 'Outra pessoa viu o pedido.'; end if;
  begin
    perform public.cancel_rental(v_first);
    raise exception 'Outra pessoa cancelou o pedido.';
  exception when insufficient_privilege then null; end;
  v_second := public.request_rental(v_item, v_day + 2, v_day + 4);

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.decide_rental(v_first, true);
  if (select status from public.rental_requests where id = v_second) <> 'declined' then
    raise exception 'O pedido nas mesmas datas continuou aberto.'; end if;
  begin
    perform public.decide_rental(v_second, true);
    raise exception 'Aceitou um pedido já recusado.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;
  begin
    delete from public.products where id = v_item;
    raise exception 'Apagou um item com aluguel aceito.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_IN_PROGRESS' then raise; end if; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_bia, 'role', 'authenticated')::text, true);
  begin
    perform public.request_rental(v_item, v_day + 1, v_day + 3);
    raise exception 'Pediu datas já reservadas.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_BUSY' then raise; end if; end;
  select count(*) into v_count from public.rental_busy_dates(v_item);
  if v_count <> 1 then raise exception 'As datas reservadas não aparecem.'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  perform public.cancel_rental(v_first);
  select count(*) into v_count from public.rental_busy_dates(v_item);
  if v_count <> 0 then raise exception 'Cancelado continuou ocupando as datas.'; end if;

  reset role;
  if not exists (select 1 from public.notifications where user_id = v_owner and type = 'rental_request' and actor_id = v_ana)
     or not exists (select 1 from public.notifications where user_id = v_ana and type = 'rental_decision' and title = 'Aluguel aceito') then
    raise exception 'Faltou aviso.'; end if;
end $$;
select 'ok' as resultado;
rollback;
