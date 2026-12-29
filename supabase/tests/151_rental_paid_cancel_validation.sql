-- Aluguel pago: até a véspera da retirada qualquer um dos dois cancela e quem alugou recebe tudo. Termina em rollback.
begin;
do $$
declare
  v_owner uuid; v_ana uuid; v_bia uuid; v_item uuid; v_id uuid; v_row public.rental_requests; v_count integer; v_i integer; v_ids uuid[] := '{}';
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

  for v_i in 1..3 loop
    set local role authenticated;
    perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
    v_id := public.request_rental(v_item, v_day + v_i * 4, v_day + v_i * 4 + 1);
    perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    perform public.decide_rental(v_id, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
    perform public.pay_rental_test(v_id, 18500, 'pix');
    reset role;
    update public.rental_requests set created_at = now() - interval '3 days' where id = v_id;
    v_ids := v_ids || v_id;
  end loop;
  -- A terceira já é hoje: não se cancela mais, só se informa um problema.
  update public.rental_requests set starts_on = v_day, ends_on = v_day + 1 where id = v_ids[3];

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_bia, 'role', 'authenticated')::text, true);
  begin
    perform public.cancel_rental(v_ids[1]);
    raise exception 'Outra pessoa cancelou.';
  exception when insufficient_privilege then null; end;

  -- Quem alugou cancela: tudo volta e os dias ficam livres.
  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  perform public.cancel_rental(v_ids[1]);
  select * into v_row from public.rental_requests where id = v_ids[1];
  if v_row.status <> 'cancelled' or v_row.cancelled_by <> v_ana or v_row.rent_refund_cents <> v_row.rent_cents
     or v_row.deposit_to_owner_cents <> 0 or v_row.deposit_returned_at is null then raise exception 'Devolução errada.'; end if;
  begin
    perform public.cancel_rental(v_ids[1]);
    raise exception 'Cancelou duas vezes.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;

  -- O dono também cancela, e quem alugou não perde nada.
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.cancel_rental(v_ids[2]);
  select * into v_row from public.rental_requests where id = v_ids[2];
  if v_row.cancelled_by <> v_owner or v_row.rent_refund_cents <> v_row.rent_cents then raise exception 'Dono cancelando errado.'; end if;
  begin
    perform public.cancel_rental(v_ids[3]);
    raise exception 'Cancelou no dia da retirada.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;

  select count(*) into v_count from public.rental_busy_dates(v_item);
  if v_count <> 1 then raise exception 'Dias não foram liberados: %', v_count; end if;
  if public.rental_times(v_item) <> 0 then raise exception 'Cancelado contou como alugado.'; end if;
  reset role;
  select count(*) into v_count from public.notifications where user_id = v_ana and title = 'Aluguel cancelado: valor devolvido';
  -- Um aviso por cancelamento, inclusive o que ela mesma fez.
  if v_count <> 2 then raise exception 'Quem alugou não foi avisado.'; end if;
end $$;
select 'ok' as resultado;
rollback;
