-- Banco descartável. Exercita o comando do job sem abrir a interface.
begin;

do $test$
declare
  v_renter uuid := gen_random_uuid();
  v_owner uuid := gen_random_uuid();
  v_unpaid uuid := gen_random_uuid();
  v_return uuid := gen_random_uuid();
  v_dispute uuid := gen_random_uuid();
  v_recent uuid := gen_random_uuid();
  v_held uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
  select id, id::text || '@example.test', '{"name":"Teste prazos de aluguel"}', now(), now()
  from unnest(array[v_renter, v_owner]) as ids(id);
  insert into public.users (id, email, role, status, onboarding_status)
  select id, id::text || '@example.test', 'client', 'active', 'completed'
  from unnest(array[v_renter, v_owner]) as ids(id)
  on conflict (id) do nothing;
  insert into private.account_cpfs (user_id, digest, last2)
  values (v_renter, decode(replace(v_renter::text, '-', ''), 'hex'), '00');

  insert into public.rental_requests (id, renter_id, owner_id, item_name, starts_on, ends_on,
    day_cents, rent_cents, deposit_cents, status)
  select id, v_renter, v_owner, 'Aluguel de teste', current_date - 10, current_date - 6,
    100, 400, 200, 'accepted'
  from unnest(array[v_unpaid, v_return, v_dispute, v_recent, v_held]) as ids(id);
  update public.rental_requests set pay_by = now() - interval '1 hour' where id = v_unpaid;
  update public.rental_requests set paid_at = now() - interval '8 days',
    received_at = now() - interval '7 days', returned_at = now() - interval '49 hours'
    where id in (v_return, v_dispute, v_recent, v_held);
  update public.rental_requests set problem_at = now() - interval '49 hours', problem_by = v_renter where id = v_dispute;
  update public.rental_requests set returned_at = now() - interval '47 hours' where id = v_recent;
  update public.rental_requests set problem_at = now() - interval '47 hours', problem_by = v_owner where id = v_held;

  -- Chamadas sem escopo vindas do caminho existente não disparam o processamento global.
  perform private.expire_rentals(null, null);
  if (select status from public.rental_requests where id = v_unpaid) <> 'accepted' then
    raise exception 'A sincronização sem escopo processou um aluguel';
  end if;
  set local role authenticated;
  begin
    perform private.process_rental_deadlines(null, null, 100);
    raise exception 'O navegador acionou o job global';
  exception when insufficient_privilege then null;
  end;
  reset role;

  perform private.process_rental_deadlines(null, null, 100);
  perform private.process_rental_deadlines(null, null, 100);
  if not exists (select 1 from public.rental_requests where id = v_unpaid and status = 'cancelled' and paid_at is null) then
    raise exception 'A reserva vencida ficou aberta';
  end if;
  if not exists (select 1 from public.rental_requests where id = v_return and deposit_returned_at is not null) then
    raise exception 'A caução elegível ficou retida';
  end if;
  if not exists (select 1 from public.rental_requests where id = v_dispute
    and team_requested_at is not null and deposit_returned_at is null) then
    raise exception 'A disputa vencida não entrou na fila ou liberou a caução';
  end if;
  if exists (select 1 from public.rental_requests where id in (v_recent, v_held)
    and (deposit_returned_at is not null or team_requested_at is not null)) then
    raise exception 'O job antecipou um prazo';
  end if;
  if (select count(*) from public.notifications where user_id in (v_renter, v_owner)
    and title = 'Aluguel cancelado por falta de pagamento') <> 2
    or (select count(*) from public.notifications where user_id in (v_renter, v_owner)
    and title = 'Caução devolvida (teste)') <> 2 then
    raise exception 'O job omitiu ou duplicou avisos';
  end if;
  if to_regclass('cron.job') is not null then
    if not exists (select 1 from cron.job where jobname = 'doke-rental-deadlines'
      and active and database = current_database()) then
      raise exception 'Job de prazos não está ativo neste banco';
    end if;
  end if;
end $test$;

rollback;
