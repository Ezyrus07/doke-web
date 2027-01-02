-- Aluguel: quem alugou e usou avalia o item uma vez, e o anúncio conta quantas vezes saiu. Termina em rollback.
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

  set local role authenticated;
  -- Antes de devolver não se avalia nem se conta.
  begin
    perform public.rate_rental(v_ids[1], 5, 'Cedo demais.', '{}');
    raise exception 'Avaliou antes de devolver.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_NOT_USED' then raise; end if; end;
  if public.rental_times(v_item) <> 0 then raise exception 'Contou antes de devolver.'; end if;

  reset role;
  -- 1: usado e devolvido. 2: não veio buscar. 3: usado, mas o dinheiro todo voltou.
  update public.rental_requests set received_at = now(), returned_at = now(), deposit_returned_at = now() where id = v_ids[1];
  update public.rental_requests set deposit_returned_at = now(), deposit_to_owner_cents = 0, rent_refund_cents = 0 where id = v_ids[2];
  update public.rental_requests set received_at = now(), returned_at = now(), deposit_returned_at = now(), rent_refund_cents = rent_cents where id = v_ids[3];
  -- 4: recebeu, nunca devolveu, e a equipe deu a caução ao dono.
  update public.rental_requests set received_at = now(), problem_at = now(), problem_by = v_owner, problem_reason = 'Não foi devolvido.',
    problem_kind = 'not_returned', deposit_returned_at = now(), deposit_to_owner_cents = deposit_cents, rent_refund_cents = 0 where id = v_ids[4];
  set local role authenticated;

  if public.rental_times(v_item) <> 1 then raise exception 'Contagem errada: %', public.rental_times(v_item); end if;
  begin
    perform public.rate_rental(v_ids[2], 5, null, '{}');
    raise exception 'Avaliou sem ter usado.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_NOT_USED' then raise; end if; end;
  begin
    perform public.rate_rental(v_ids[4], 1, 'Fiquei com ele.', '{}');
    raise exception 'Quem não devolveu avaliou.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_NOT_USED' then raise; end if; end;
  begin
    perform public.rate_rental(v_ids[1], 6, null, '{}');
    raise exception 'Nota inválida.';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.rate_rental(v_ids[1], 5, null, array[gen_random_uuid()]);
    raise exception 'Foto que não existe.';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  begin
    perform public.rate_rental(v_ids[1], 5, 'Meu próprio item.', '{}');
    raise exception 'O dono avaliou.';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_bia, 'role', 'authenticated')::text, true);
  begin
    perform public.rate_rental(v_ids[1], 1, 'Não aluguei.', '{}');
    raise exception 'Outra pessoa avaliou.';
  exception when insufficient_privilege then null; end;
  begin
    insert into storage.objects (bucket_id, name) values ('product-review-media', v_bia::text || '/' || gen_random_uuid());
    raise exception 'Outra pessoa enviou foto.';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  insert into storage.objects (bucket_id, name) values ('product-review-media', v_ana::text || '/' || v_photo);
  perform public.rate_rental(v_ids[1], 4, 'Furou bem.', array[v_photo]);
  begin
    perform public.rate_rental(v_ids[1], 5, 'De novo.', '{}');
    raise exception 'Avaliou duas vezes.';
  exception when raise_exception then if sqlerrm <> 'DOKE_REVIEW_EXISTS' then raise; end if; end;
  select count(*) into v_count from public.list_my_rental_reviews(v_ids) where rental_id = v_ids[1] and rating = 4;
  if v_count <> 1 then raise exception 'Não devolve a própria nota.'; end if;

  -- A avaliação aparece no anúncio para qualquer pessoa, sem revelar o aluguel.
  set local role anon;
  select count(*) into v_count from public.product_reviews where product_id = v_item and rating = 4;
  if v_count <> 1 then raise exception 'Visitante não vê a avaliação.'; end if;
  if public.rental_times(v_item) <> 1 then raise exception 'Visitante não vê a contagem.'; end if;
  begin
    execute 'select rental_id from public.product_reviews limit 1';
    raise exception 'Visitante viu o aluguel.';
  exception when insufficient_privilege then null; end;
  reset role;
  if has_function_privilege('anon', 'public.rate_rental(uuid, integer, text, uuid[])', 'execute') then
    raise exception 'Visitante avalia.'; end if;
  select count(*) into v_count from public.notifications where user_id = v_owner and title = 'Nova avaliação' and target_url = 'produto.html?id=' || v_item;
  if v_count < 1 then raise exception 'Dono não foi avisado.'; end if;
  select count(*) into v_count from public.notifications where user_id = v_ana and event_key = 'review_reminder:aluguel:' || v_ids[1] and read_at is not null;
  if v_count <> 1 then raise exception 'Lembrete errado.'; end if;
end $$;
select 'ok' as resultado;
rollback;
