-- Banco descartável. Sem chamadas ao Storage remoto.
begin;
do $test$
declare
  v_renter uuid := gen_random_uuid();
  v_owner uuid := gen_random_uuid();
  v_id uuid := gen_random_uuid();
  v_attached uuid;
  v_expired uuid;
  v_return uuid;
  v_legacy text := v_renter::text || '/' || gen_random_uuid()::text;
  v_prefix text := v_renter::text || '/';
begin
  insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
  select id, id::text || '@example.test', '{"name":"Teste de rascunhos"}', now(), now()
  from unnest(array[v_renter, v_owner]) ids(id);
  insert into public.users (id, email, role, status, onboarding_status)
  select id, id::text || '@example.test', 'client', 'active', 'completed'
  from unnest(array[v_renter, v_owner]) ids(id) on conflict (id) do nothing;
  insert into private.account_cpfs (user_id, digest, last2)
  values (v_renter, decode(replace(v_renter::text, '-', ''), 'hex'), '00');
  insert into public.rental_requests (id, renter_id, owner_id, item_name, starts_on, ends_on,
    status, day_cents, rent_cents, deposit_cents, paid_at)
  values (v_id, v_renter, v_owner, 'Rascunhos de teste', current_date - 2, current_date + 2,
    'accepted', 100, 400, 200, now());
  insert into storage.objects (bucket_id, name) values ('rental-photos', v_legacy);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  begin
    perform public.reserve_rental_photo_draft(v_id, 'pickup');
    raise exception 'Dono obteve vaga de retirada';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', v_renter::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_renter, 'role', 'authenticated')::text, true);
  v_attached := public.reserve_rental_photo_draft(v_id, 'pickup');
  v_expired := public.reserve_rental_photo_draft(v_id, 'pickup');
  perform public.reserve_rental_photo_draft(v_id, 'pickup');
  begin
    perform public.reserve_rental_photo_draft(v_id, 'pickup');
    raise exception 'Quarto rascunho aceito na etapa';
  exception when check_violation then
    if sqlerrm <> 'DOKE_RENTAL_PHOTO_DRAFT_LIMIT' then raise; end if;
  end;
  begin
    insert into storage.objects (bucket_id, name) values ('rental-photos', v_prefix || gen_random_uuid());
    raise exception 'Upload sem reserva aceito';
  exception when insufficient_privilege then null;
  end;
  insert into storage.objects (bucket_id, name) values
    ('rental-photos', v_prefix || v_attached), ('rental-photos', v_prefix || v_expired);
  begin
    perform public.claim_rental_photo_cleanup(100);
    raise exception 'Navegador acionou a limpeza';
  exception when insufficient_privilege then null;
  end;
  reset role;
  update public.rental_requests set received_at = now(), pickup_photo = v_attached where id = v_id;
  update private.rental_photo_drafts set expires_at = now() - interval '1 minute'
    where id in (v_attached, v_expired);
  if not exists (select 1 from public.claim_rental_photo_cleanup(100) where object_path = v_prefix || v_expired)
     or (select state from private.rental_photo_drafts where id = v_attached) <> 'attached'
     or exists (select 1 from private.rental_photo_drafts where object_path = v_legacy) then
    raise exception 'Seleção de limpeza incorreta';
  end if;
  begin
    update public.rental_requests set pickup_photo = v_expired where id = v_id;
    raise exception 'Rascunho reservado para remoção virou prova';
  exception when check_violation then
    if sqlerrm <> 'DOKE_RENTAL_PHOTO_DRAFT_INVALID' then raise; end if;
  end;
  perform public.finish_rental_photo_cleanup(v_prefix || v_expired);
  if (select state from private.rental_photo_drafts where id = v_expired) <> 'removed' then
    raise exception 'Confirmação da remoção não ficou registrada';
  end if;

  set local role authenticated;
  v_return := public.reserve_rental_photo_draft(v_id, 'return');
  perform public.reserve_rental_photo_draft(v_id, 'problem');
  reset role;
  begin
    update public.rental_requests set problem_by = v_renter, problem_photo = v_return where id = v_id;
    raise exception 'Foto reservada para devolução foi anexada na disputa';
  exception when check_violation then
    if sqlerrm <> 'DOKE_RENTAL_PHOTO_DRAFT_INVALID' then raise; end if;
  end;
end $test$;
rollback;
