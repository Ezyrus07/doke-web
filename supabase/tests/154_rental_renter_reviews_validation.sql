-- Aluguel: o dono avalia quem alugou, uma vez, e só quem tem pedido dessa pessoa vê a nota. Termina em rollback.
begin;
do $$
declare
  v_owner uuid; v_ana uuid; v_bia uuid; v_item uuid; v_id uuid; v_count integer; v_i integer; v_ids uuid[] := '{}';
  v_day date := (now() at time zone 'America/Sao_Paulo')::date;
  v_photo uuid := gen_random_uuid();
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

  for v_i in 1..4 loop
    set local role authenticated;
    perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
    v_id := public.request_rental(v_item, v_day + v_i * 4, v_day + v_i * 4 + 1);
    perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    perform public.decide_rental(v_id, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
    perform public.pay_rental_test(v_id, 18500, 'pix');
    reset role;
    update public.rental_requests set starts_on = v_day - v_i * 3, ends_on = v_day - v_i * 3 + 1, created_at = now() - interval '3 days' where id = v_id;
    v_ids := v_ids || v_id;
  end loop;

  -- 1: usado e devolvido. 2: não veio buscar.
  update public.rental_requests set received_at = now(), returned_at = now(), deposit_returned_at = now() where id = v_ids[1];
  update public.rental_requests set deposit_returned_at = now(), deposit_to_owner_cents = 0, rent_refund_cents = 0 where id = v_ids[2];
  set local role authenticated;

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  begin
    perform public.rate_renter(v_ids[2], 5, null);
    raise exception 'Avaliou quem não usou.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_NOT_USED' then raise; end if; end;
  begin
    perform public.rate_renter(v_ids[1], 6, null);
    raise exception 'Nota inválida.';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  begin
    perform public.rate_renter(v_ids[1], 5, 'Eu mesmo.');
    raise exception 'Quem alugou avaliou a si.';
  exception when insufficient_privilege then null; end;
  select count(*) into v_count from public.list_rental_renter_ratings(v_ids);
  if v_count <> 0 then raise exception 'Quem alugou viu a própria nota.'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_bia, 'role', 'authenticated')::text, true);
  begin
    perform public.rate_renter(v_ids[1], 1, 'Não é meu.');
    raise exception 'Outra pessoa avaliou.';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.rate_renter(v_ids[1], 4, 'Devolveu no dia.');
  begin
    perform public.rate_renter(v_ids[1], 1, 'Mudei de ideia.');
    raise exception 'Avaliou duas vezes.';
  exception when raise_exception then if sqlerrm <> 'DOKE_REVIEW_EXISTS' then raise; end if; end;
  -- A nota acompanha os outros pedidos da mesma pessoa.
  select count(*) into v_count from public.list_rental_renter_ratings(v_ids)
   where total = 1 and average = 4 and last_comment = 'Devolveu no dia.';
  if v_count <> 4 then raise exception 'Nota não acompanha a pessoa: %', v_count; end if;
  select count(*) into v_count from public.list_rental_renter_ratings(v_ids) where my_rating = 4;
  if v_count <> 1 then raise exception 'Não devolve a própria nota do aluguel.'; end if;
  -- Não devolveu: a nota só vale quando a reclamação já terminou a favor do dono.
  reset role;
  update public.rental_requests set received_at = now(), problem_kind = 'not_returned', problem_by = v_owner,
    problem_at = now(), problem_reason = 'Não trouxe de volta.' where id in (v_ids[3], v_ids[4]);
  set local role authenticated;
  begin
    perform public.rate_renter(v_ids[3], 1, null);
    raise exception 'Avaliou com a reclamação em aberto.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_NOT_USED' then raise; end if; end;
  reset role;
  update public.rental_requests set deposit_returned_at = now(), deposit_to_owner_cents = 0, rent_refund_cents = 0 where id = v_ids[3]; -- os dois concordaram, sem cobrança
  update public.rental_requests set deposit_returned_at = now(), deposit_to_owner_cents = 0, rent_refund_cents = 0,
    team_decided_at = now() where id = v_ids[4];
  set local role authenticated;
  begin
    perform public.rate_renter(v_ids[4], 1, null);
    raise exception 'Avaliou reclamação que não se confirmou.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_NOT_USED' then raise; end if; end;
  perform public.rate_renter(v_ids[3], 2, 'Não devolveu.');
  select count(*) into v_count from public.list_rental_renter_ratings(v_ids) where total = 2 and average = 3;
  if v_count <> 4 then raise exception 'Nota de quem não devolveu não conta: %', v_count; end if;
  begin
    execute 'select 1 from public.rental_renter_reviews limit 1';
    raise exception 'Leu a tabela direto.';
  exception when insufficient_privilege then null; end;
  reset role;
  if has_function_privilege('anon', 'public.rate_renter(uuid, integer, text)', 'execute')
     or has_function_privilege('anon', 'public.list_rental_renter_ratings(uuid[])', 'execute') then
    raise exception 'Visitante acessa.'; end if;
end $$;
select 'ok' as resultado;
rollback;
