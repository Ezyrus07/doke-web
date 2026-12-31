-- Banco descartável. Confirma o acesso da equipe e a preservação do acesso das partes.
begin;
do $test$
declare
  v_renter uuid := gen_random_uuid();
  v_owner uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_rental uuid := gen_random_uuid();
  v_photo uuid := gen_random_uuid();
  v_path text := v_renter::text || '/' || v_photo::text;
  v_actor uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
  select id, id::text || '@example.test', '{"name":"Teste de fotos de aluguel"}', now(), now()
  from unnest(array[v_renter, v_owner, v_admin, v_other]) as ids(id);
  insert into public.users (id, email, role, status, onboarding_status)
  select id, id::text || '@example.test', case when id = v_admin then 'admin' else 'client' end, 'active', 'completed'
  from unnest(array[v_renter, v_owner, v_admin, v_other]) as ids(id)
  on conflict (id) do update set role = excluded.role, status = excluded.status;
  insert into private.account_cpfs (user_id, digest, last2)
  values (v_renter, decode(replace(v_renter::text, '-', ''), 'hex'), '00');
  insert into storage.objects (bucket_id, name) values ('rental-photos', v_path);
  insert into public.rental_requests (id, renter_id, owner_id, item_name, starts_on, ends_on,
    day_cents, rent_cents, deposit_cents, status, paid_at, problem_at, problem_by, problem_photo, team_requested_at)
  values (v_rental, v_renter, v_owner, 'Aluguel de teste', current_date - 2, current_date + 2,
    100, 400, 200, 'accepted', now(), now(), v_renter, v_photo, now());

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  if not exists (select 1 from storage.objects where bucket_id = 'rental-photos' and name = v_path) then
    raise exception 'A equipe não viu a foto durante a análise';
  end if;
  perform public.decide_rental_case(v_rental, 0, 400, 'Devolução aprovada no teste');
  if exists (select 1 from storage.objects where bucket_id = 'rental-photos' and name = v_path) then
    raise exception 'A equipe ainda viu a foto depois da decisão';
  end if;
  foreach v_actor in array array[v_owner, v_renter] loop
    perform set_config('request.jwt.claim.sub', v_actor::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_actor, 'role', 'authenticated')::text, true);
    if not exists (select 1 from storage.objects where bucket_id = 'rental-photos' and name = v_path) then
      raise exception 'Participante perdeu acesso à própria prova';
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  if exists (select 1 from storage.objects where bucket_id = 'rental-photos' and name = v_path) then
    raise exception 'Terceiro viu a foto do aluguel';
  end if;
  reset role;
end;
$test$;
rollback;
