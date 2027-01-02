-- Aluguel: retirada, devolução, fotos e a caução voltando (pelo dono ou sozinha em 48h). Termina em rollback.
begin;
do $$
declare
  v_owner uuid; v_ana uuid; v_bia uuid; v_item uuid; v_id uuid; v_other uuid; v_row public.rental_requests; v_count integer;
  v_day date := (now() at time zone 'America/Sao_Paulo')::date;
  v_photo uuid := gen_random_uuid(); v_loose uuid := gen_random_uuid();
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
  v_id := public.request_rental(v_item, v_day, v_day + 1);
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.decide_rental(v_id, true);

  -- Sem pagar não há retirada.
  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  begin
    perform public.receive_rental(v_id);
    raise exception 'Retirou sem pagar.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;
  perform public.pay_rental_test(v_id, 18500, 'pix');

  begin
    perform public.return_rental(v_id);
    raise exception 'Devolveu o que não recebeu.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;
  begin
    perform public.receive_rental(v_id, v_photo);
    raise exception 'Aceitou foto que não existe.';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.finish_rental(v_id);
    raise exception 'Quem aluga devolveu a própria caução.';
  exception when insufficient_privilege then null; end;
  begin
    update public.rental_requests set deposit_returned_at = now() where id = v_id;
    raise exception 'Mexeu direto na tabela.';
  exception when insufficient_privilege then null; end;

  -- Só as duas pessoas do aluguel mexem.
  perform set_config('request.jwt.claims', json_build_object('sub', v_bia, 'role', 'authenticated')::text, true);
  begin
    perform public.receive_rental(v_id);
    raise exception 'Outra pessoa retirou.';
  exception when insufficient_privilege then null; end;
  begin
    perform public.finish_rental(v_id);
    raise exception 'Outra pessoa encerrou.';
  exception when insufficient_privilege then null; end;
  begin
    insert into storage.objects (bucket_id, name) values ('rental-photos', v_bia::text || '/' || gen_random_uuid());
    raise exception 'Quem não alugou enviou foto.';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  v_photo := public.reserve_rental_photo_draft(v_id, 'pickup');
  v_loose := public.reserve_rental_photo_draft(v_id, 'pickup');
  insert into storage.objects (bucket_id, name) values ('rental-photos', v_ana::text || '/' || v_photo);
  insert into storage.objects (bucket_id, name) values ('rental-photos', v_ana::text || '/' || v_loose);
  perform public.receive_rental(v_id, v_photo);
  perform public.receive_rental(v_id);
  select * into v_row from public.rental_requests where id = v_id;
  if v_row.received_at is null or v_row.pickup_photo is distinct from v_photo then raise exception 'Retirada não ficou gravada.'; end if;

  -- O dono vê a foto do aluguel, e só ela; quem é de fora não vê nada.
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  select count(*) into v_count from storage.objects where bucket_id = 'rental-photos' and name like v_ana::text || '/%';
  if v_count <> 1 then raise exception 'Dono vê % fotos.', v_count; end if;
  begin
    perform public.return_rental(v_id);
    raise exception 'O dono marcou a devolução.';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_bia, 'role', 'authenticated')::text, true);
  select count(*) into v_count from storage.objects where bucket_id = 'rental-photos' and name like v_ana::text || '/%';
  if v_count <> 0 then raise exception 'Outra pessoa vê a foto.'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  perform public.return_rental(v_id);
  select * into v_row from public.rental_requests where id = v_id;
  if v_row.returned_at is null or v_row.deposit_returned_at is not null then raise exception 'Devolução errada.'; end if;

  -- Antes de 48h a caução continua guardada; depois, volta sozinha.
  reset role;
  update public.rental_requests set returned_at = now() - interval '47 hours' where id = v_id;
  set local role authenticated;
  perform public.sync_rentals();
  select * into v_row from public.rental_requests where id = v_id;
  if v_row.deposit_returned_at is not null then raise exception 'Caução voltou antes das 48h.'; end if;
  reset role;
  update public.rental_requests set returned_at = now() - interval '49 hours' where id = v_id;
  set local role authenticated;
  perform public.sync_rentals();
  select * into v_row from public.rental_requests where id = v_id;
  if v_row.deposit_returned_at is null then raise exception 'Caução não voltou em 48h.'; end if;

  -- Se ninguém marcou a devolução, o dono encerra só depois de dois dias do fim.
  v_other := public.request_rental(v_item, v_day + 5, v_day + 6);
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform public.decide_rental(v_other, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  perform public.pay_rental_test(v_other, 18500, 'pix');
  begin
    perform public.receive_rental(v_other);
    raise exception 'Retirou antes do dia.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  begin
    perform public.finish_rental(v_other);
    raise exception 'Encerrou antes do dia da retirada.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;
  reset role;
  update public.rental_requests set starts_on = v_day - 4, ends_on = v_day - 3 where id = v_other;
  set local role authenticated;
  perform public.finish_rental(v_other);
  perform public.finish_rental(v_other);
  select * into v_row from public.rental_requests where id = v_other;
  if v_row.deposit_returned_at is null then raise exception 'Dono não conseguiu encerrar.'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
  begin
    perform public.receive_rental(v_other);
    raise exception 'Retirou aluguel encerrado.';
  exception when raise_exception then if sqlerrm <> 'DOKE_RENTAL_CHANGED' then raise; end if; end;
  -- Foto que é prova não pode ser trocada, mesmo que o arquivo tenha sumido.
  reset role;
  update public.rental_requests set return_photo = gen_random_uuid(), deposit_returned_at = null where id = v_other;
  select * into v_row from public.rental_requests where id = v_other;
  set local role authenticated;
  begin
    insert into storage.objects (bucket_id, name) values ('rental-photos', v_ana::text || '/' || v_row.return_photo);
    raise exception 'Enviou outra foto no lugar de uma prova.';
  exception when insufficient_privilege then null; end;

  -- Excluir a conta não apaga a prova; a foto solta continua saindo com a conta.
  reset role;
  update public.users set status = 'deleted' where id = v_ana;
  set local role authenticated;
  if private.is_closed_account_file('rental-photos', v_ana::text || '/' || v_photo) then
    raise exception 'Conta excluída apaga a foto do aluguel.'; end if;
  if not private.is_closed_account_file('rental-photos', v_ana::text || '/' || gen_random_uuid()) then
    raise exception 'Foto solta ficou presa.'; end if;

  reset role;
  if has_function_privilege('anon', 'public.receive_rental(uuid, uuid)', 'execute')
     or has_function_privilege('anon', 'public.return_rental(uuid, uuid)', 'execute')
     or has_function_privilege('anon', 'public.finish_rental(uuid)', 'execute') then
    raise exception 'Visitante com permissão.'; end if;
end $$;
select 'ok' as resultado;
rollback;
