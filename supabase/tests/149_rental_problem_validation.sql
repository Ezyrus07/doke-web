-- Aluguel: informar um problema, concordar ou não, e a equipe decidir a caução. Termina em rollback.
begin;
do $$
declare
  v_owner uuid; v_ana uuid; v_bia uuid; v_admin uuid; v_item uuid; v_id uuid; v_row public.rental_requests; v_count integer;
  v_day date := (now() at time zone 'America/Sao_Paulo')::date;
  v_photo uuid := gen_random_uuid(); v_i integer; v_ids uuid[] := '{}';
begin
  select id into strict v_owner from public.users u where u.status = 'active' and not private.is_suspended(u.id)
    and u.role not in ('admin', 'moderator', 'support') order by id limit 1;
  select id into strict v_ana from public.users u where u.status = 'active' and not private.is_suspended(u.id)
    and u.role not in ('admin', 'moderator', 'support') and id <> v_owner order by id limit 1;
  select id into strict v_bia from public.users u where u.status = 'active' and not private.is_suspended(u.id)
    and u.role not in ('admin', 'moderator', 'support') and id not in (v_owner, v_ana) order by id limit 1;
  select id into strict v_admin from public.users u where u.status = 'active' and u.role = 'admin' order by id limit 1;

  insert into public.products (seller_id, category_id, name, description, city, state, mode, rental_day_cents, rental_deposit_cents)
  values (v_owner, 'ferramentas', 'Furadeira do teste', 'Item usado só neste teste.', 'Salvador', 'BA', 'rent', 3500, 15000)
  returning id into v_item;
  update public.products set review_status = 'approved' where id = v_item;

  -- Quatro aluguéis pagos e começando hoje (as datas são acertadas por fora, como administrador do banco).
  for v_i in 1..5 loop
    set local role authenticated;
    perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
    v_id := public.request_rental(v_item, v_day + v_i * 4, v_day + v_i * 4 + 1);
    perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    perform public.decide_rental(v_id, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
    perform public.pay_rental_test(v_id, 18500, 'pix');
    reset role;
    -- created_at recua por causa do limite de pedidos por dia.
    update public.rental_requests set starts_on = v_day - v_i * 3, ends_on = v_day - v_i * 3 + 1, created_at = now() - interval '3 days' where id = v_id;
    v_ids := v_ids || v_id;
  end loop;

  -- Cada lado só informa o que já poderia ter acontecido. O quinto aluguel passa por todos os momentos.
  declare
    v_late uuid := v_ids[5]; v_moment record; v_ok boolean;
  begin
    for v_moment in
      select * from (values
        (0, 2, false, false, 'owner', 'no_show'), (0, 2, false, false, 'owner', 'damaged'), (0, 2, false, false, 'owner', 'other'),
        (-1, 1, false, false, 'owner', 'damaged'), (-1, 1, false, false, 'owner', 'not_returned'),
        (-1, 1, true, false, 'owner', 'no_show'), (-1, 1, true, false, 'owner', 'damaged'), (-1, 1, true, false, 'owner', 'other'),
        (-1, 1, true, false, 'renter', 'not_received'), (-4, -2, true, false, 'renter', 'defect'),
        (-4, -2, true, false, 'owner', 'no_show'), (-4, -2, true, true, 'owner', 'not_returned'),
        (-4, -2, true, true, 'renter', 'defect'), (-1, 1, false, false, 'renter', 'damaged'),
        (-1, 1, false, false, 'owner', 'inventado')) m(start_in, end_in, received, returned, who, kind)
    loop
      reset role;
      update public.rental_requests set starts_on = v_day + v_moment.start_in, ends_on = v_day + v_moment.end_in,
        received_at = case when v_moment.received then now() end, returned_at = case when v_moment.returned then now() end where id = v_late;
      set local role authenticated;
      perform set_config('request.jwt.claims', json_build_object('sub', case v_moment.who when 'owner' then v_owner else v_ana end, 'role', 'authenticated')::text, true);
      v_ok := false;
      begin
        perform public.open_rental_problem(v_late, v_moment.kind, 'Fora de hora.', 100);
      exception when raise_exception then
        if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if;
        v_ok := true;
      end;
      if not v_ok then raise exception 'Aceitou fora de hora: %', v_moment; end if;
    end loop;
    -- "Outro motivo" antes de poder cobrar dano não pede caução, mesmo que o pedido venha com valor.
    reset role;
    update public.rental_requests set starts_on = v_day - 1, ends_on = v_day + 1, received_at = null, returned_at = null where id = v_late;
    set local role authenticated;
    perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    begin
      perform public.open_rental_problem(v_late, 'other', 'Quero a caução.', 15000);
      reset role;
      select * into v_row from public.rental_requests where id = v_late;
      if v_row.problem_owner_cents <> 0 then raise exception 'Outro motivo pediu a caução cedo demais.'; end if;
      raise exception using errcode = 'P0002';
    exception when no_data_found then null; end;
    -- Não veio buscar: a partir do dia seguinte. A caução volta inteira e as diárias ficam com o dono.
    reset role;
    update public.rental_requests set starts_on = v_day - 1, ends_on = v_day + 1, received_at = null, returned_at = null where id = v_late;
    set local role authenticated;
    perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    perform public.open_rental_problem(v_late, 'no_show', 'Não veio buscar.', 15000);
    perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
    perform public.answer_rental_problem(v_late, true, '');
    select * into v_row from public.rental_requests where id = v_late;
    if v_row.deposit_to_owner_cents <> 0 or v_row.rent_refund_cents <> 0 or v_row.deposit_returned_at is null then
      raise exception 'Não veio buscar errado.'; end if;
    reset role;
  end;

  set local role authenticated;
  -- Sem devolução marcada, o dono não encerra logo depois: quem alugou ainda precisa poder reclamar.
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  begin
    perform public.finish_rental(v_ids[1]);
    raise exception 'Encerrou sem devolução.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;
  -- Passadas 48h da devolução não se abre mais problema, mesmo que ninguém tenha aberto o app.
  reset role;
  update public.rental_requests set returned_at = now() - interval '49 hours' where id = v_ids[2];
  set local role authenticated;
  begin
    perform public.open_rental_problem(v_ids[2], 'damaged', 'Atrasado demais.', 100);
    raise exception 'Abriu problema fora do prazo.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;
  reset role;
  update public.rental_requests set returned_at = null where id = v_ids[2];
  set local role authenticated;

  -- O dono informa: precisa dizer quanto da caução quer, dentro do limite.
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  begin
    perform public.open_rental_problem(v_ids[1], 'damaged', 'Voltou com a broca quebrada.', 15001);
    raise exception 'Pediu mais que a caução.';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.open_rental_problem(v_ids[1], 'damaged', 'Voltou com a broca quebrada.', null);
    raise exception 'Dono sem valor.';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.open_rental_problem(v_ids[1], 'damaged', 'x', 5000);
    raise exception 'Sem motivo.';
  exception when invalid_parameter_value then null; end;
  v_photo := public.reserve_rental_photo_draft(v_ids[1], 'problem');
  insert into storage.objects (bucket_id, name) values ('rental-photos', v_owner::text || '/' || v_photo);
  perform public.open_rental_problem(v_ids[1], 'damaged', 'Voltou com a broca quebrada.', 5000, v_photo);
  begin
    perform public.open_rental_problem(v_ids[1], 'damaged', 'Outra coisa.', 100);
    raise exception 'Dois problemas no mesmo aluguel.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_PROBLEM_OPEN' then raise; end if; end;
  -- Com problema aberto, ninguém solta a caução por fora, nem o relógio.
  begin
    perform public.finish_rental(v_ids[1]);
    raise exception 'Encerrou com problema aberto.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_PROBLEM_OPEN' then raise; end if; end;
  begin
    perform public.answer_rental_problem(v_ids[1], true, '');
    raise exception 'Quem abriu respondeu a si mesmo.';
  exception when insufficient_privilege then null; end;
  reset role;
  update public.rental_requests set returned_at = now() - interval '49 hours' where id = v_ids[1];
  set local role authenticated;
  perform public.sync_rentals();
  select * into v_row from public.rental_requests where id = v_ids[1];
  if v_row.deposit_returned_at is not null then raise exception 'Caução voltou sozinha com problema aberto.'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_bia, 'role', 'authenticated')::text, true);
  begin
    perform public.answer_rental_problem(v_ids[1], true, '');
    raise exception 'Outra pessoa respondeu.';
  exception when insufficient_privilege then null; end;
  begin
    perform public.open_rental_problem(v_ids[2], 'other', 'Não é meu.', null);
    raise exception 'Outra pessoa abriu problema.';
  exception when insufficient_privilege then null; end;
  select count(*) into v_count from storage.objects where bucket_id = 'rental-photos' and name = v_owner::text || '/' || v_photo;
  if v_count <> 0 then raise exception 'Outra pessoa vê a foto.'; end if;
  begin
    perform public.list_rental_cases();
    raise exception 'Quem não é da equipe viu a fila.';
  exception when insufficient_privilege then null; end;

  -- Quem aluga vê a foto e concorda: o valor pedido fica com o dono, o resto volta.
  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  select count(*) into v_count from storage.objects where bucket_id = 'rental-photos' and name = v_owner::text || '/' || v_photo;
  if v_count <> 1 then raise exception 'Quem aluga não vê a foto do problema.'; end if;
  perform public.answer_rental_problem(v_ids[1], true, '');
  select * into v_row from public.rental_requests where id = v_ids[1];
  if v_row.deposit_to_owner_cents <> 5000 or v_row.deposit_returned_at is null then raise exception 'Acordo errado.'; end if;

  -- Não concordou: vai para a equipe, que decide.
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.open_rental_problem(v_ids[2], 'damaged', 'Não voltou a maleta.', 15000);
  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  begin
    perform public.answer_rental_problem(v_ids[2], false, '');
    raise exception 'Discordou sem explicar.';
  exception when invalid_parameter_value then null; end;
  perform public.answer_rental_problem(v_ids[2], false, 'A maleta voltou junto.');
  select * into v_row from public.rental_requests where id = v_ids[2];
  if v_row.team_requested_at is null or v_row.deposit_returned_at is not null then raise exception 'Não foi para a equipe.'; end if;
  begin
    perform public.decide_rental_case(v_ids[2], 0, 0, 'Eu mesmo.');
    raise exception 'Quem aluga decidiu o caso.';
  exception when insufficient_privilege then null; end;

  -- Quem aluga informa (não recebeu); sem resposta em 48h o caso sobe sozinho.
  perform public.open_rental_problem(v_ids[3], 'not_received', 'Não recebi o item.', null);
  reset role;
  update public.rental_requests set problem_at = now() - interval '49 hours' where id = v_ids[3];
  set local role authenticated;
  perform public.sync_rentals();
  select * into v_row from public.rental_requests where id = v_ids[3];
  if v_row.team_requested_at is null then raise exception 'Sem resposta não subiu.'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.list_rental_cases() where rental_id in (v_ids[2], v_ids[3]);
  if v_count <> 2 then raise exception 'Fila com % casos.', v_count; end if;
  select count(*) into v_count from storage.objects where bucket_id = 'rental-photos' and name = v_owner::text || '/' || v_photo;
  if v_count <> 0 then raise exception 'Equipe vê foto de caso que não foi para ela.'; end if;
  begin
    perform public.decide_rental_case(v_ids[2], 15001, 0, 'Demais.');
    raise exception 'Decidiu acima da caução.';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.decide_rental_case(v_ids[2], 100, 0, '');
    raise exception 'Decidiu sem explicar.';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.decide_rental_case(v_ids[2], 100, 3501, 'Demais.');
    raise exception 'Devolveu mais diárias do que pagou.';
  exception when invalid_parameter_value then null; end;
  perform public.decide_rental_case(v_ids[2], 3000, 0, 'A maleta aparece na foto da devolução.');
  perform public.decide_rental_case(v_ids[3], 0, 3500, 'O dono não provou a entrega.');
  -- A equipe não lê a tabela: confere como administrador do banco.
  reset role;
  select * into v_row from public.rental_requests where id = v_ids[2];
  if v_row.deposit_to_owner_cents <> 3000 or v_row.deposit_returned_at is null or v_row.rent_refund_cents <> 0 then
    raise exception 'Decisão errada.'; end if;
  select * into v_row from public.rental_requests where id = v_ids[3];
  if v_row.deposit_to_owner_cents <> 0 or v_row.rent_refund_cents <> 3500 then raise exception 'Reembolso errado.'; end if;
  set local role authenticated;
  begin
    perform public.decide_rental_case(v_ids[2], 0, 0, 'De novo.');
    raise exception 'Decidiu duas vezes.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;

  -- Quem aluga informa e o dono concorda: tudo volta, diárias também.
  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  perform public.open_rental_problem(v_ids[4], 'defect', 'Veio sem funcionar.', null);
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.answer_rental_problem(v_ids[4], true, '');
  select * into v_row from public.rental_requests where id = v_ids[4];
  if v_row.deposit_to_owner_cents <> 0 or v_row.rent_refund_cents <> 3500 or v_row.deposit_returned_at is null then
    raise exception 'Acordo de quem aluga errado.'; end if;
  begin
    perform public.open_rental_problem(v_ids[4], 'damaged', 'Depois de encerrado.', 100);
    raise exception 'Abriu em aluguel encerrado.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;
  reset role;
  if has_function_privilege('anon', 'public.open_rental_problem(uuid, text, text, integer, uuid)', 'execute')
     or has_function_privilege('anon', 'public.answer_rental_problem(uuid, boolean, text)', 'execute')
     or has_function_privilege('anon', 'public.decide_rental_case(uuid, integer, integer, text)', 'execute') then
    raise exception 'Visitante com permissão.'; end if;
end $$;
select 'ok' as resultado;
rollback;
