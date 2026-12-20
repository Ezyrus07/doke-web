-- O @ identifica a pessoa numa plataforma com pagamento e avaliação:
-- uma troca por mês; o @ deixado fica reservado por 90 dias para o antigo dono;
-- uma correção livre nas primeiras 48 horas da conta.

create table if not exists private.username_changes (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  old_username text not null,
  is_correction boolean not null default false,
  changed_at timestamptz not null default now()
);
create index if not exists username_changes_user_idx on private.username_changes (user_id, changed_at desc);
create index if not exists username_changes_old_idx on private.username_changes (old_username, changed_at desc);
alter table private.username_changes enable row level security;
revoke all on private.username_changes from public, anon, authenticated;

create or replace function private.username_held(p_username text, p_user_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog
as $$
  select exists (
    select 1 from private.username_changes c
    where c.old_username = p_username
      and c.user_id is distinct from p_user_id
      and c.changed_at > now() - interval '90 days'
  )
$$;
revoke all on function private.username_held(text, uuid) from public, anon, authenticated;

create or replace function private.username_next_change_at(p_user_id uuid)
returns timestamptz language sql stable security definer set search_path = pg_catalog
as $$
  select max(changed_at) + interval '1 month'
  from private.username_changes
  where user_id = p_user_id and not is_correction
$$;
revoke all on function private.username_next_change_at(uuid) from public, anon, authenticated;

create or replace function private.has_free_username_correction(p_user_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog
as $$
  select exists (
    select 1 from public.user_profiles p
    where p.user_id = p_user_id and p.created_at > now() - interval '48 hours'
  ) and not exists (
    select 1 from private.username_changes c where c.user_id = p_user_id
  )
$$;
revoke all on function private.has_free_username_correction(uuid) from public, anon, authenticated;

create or replace function private.limit_username_change()
returns trigger language plpgsql security definer set search_path = pg_catalog
as $$
declare
  v_correction boolean;
begin
  if tg_op = 'INSERT' then
    -- Cadastro nunca falha por causa da reserva: recebe um sufixo.
    if private.username_held(new.username, new.user_id) then
      new.username := left(new.username, 20) || '_' || left(replace(new.user_id::text, '-', ''), 8);
    end if;
    return new;
  end if;

  if new.username is not distinct from old.username then
    return new;
  end if;
  if private.username_held(new.username, new.user_id) then
    raise exception using errcode = '23505', message = 'DOKE_PROFILE_USERNAME_TAKEN';
  end if;

  -- O limite vale para a troca feita pela própria pessoa; suporte e manutenção passam.
  if (select auth.uid()) is distinct from new.user_id then
    v_correction := true;
  else
    v_correction := private.has_free_username_correction(new.user_id);
    if not v_correction and private.username_next_change_at(new.user_id) > now() then
      raise exception using errcode = '22023', message = 'DOKE_PROFILE_USERNAME_CHANGE_TOO_SOON';
    end if;
  end if;

  insert into private.username_changes (user_id, old_username, is_correction)
  values (new.user_id, old.username, v_correction);
  return new;
end;
$$;
revoke all on function private.limit_username_change() from public, anon, authenticated;

-- Roda depois de trg_enforce_user_profile_username (ordem alfabética), com o @ já normalizado.
drop trigger if exists trg_limit_username_change on public.user_profiles;
create trigger trg_limit_username_change
before insert or update of username on public.user_profiles
for each row execute function private.limit_username_change();

create or replace function public.get_username_change_status()
returns jsonb language plpgsql stable security definer set search_path = pg_catalog
as $$
declare
  v_uid uuid := (select auth.uid());
  v_next timestamptz;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'AUTH_REQUIRED';
  end if;
  if private.has_free_username_correction(v_uid) then
    return jsonb_build_object('freeCorrection', true, 'nextChangeAt', null);
  end if;
  v_next := private.username_next_change_at(v_uid);
  return jsonb_build_object('freeCorrection', false, 'nextChangeAt', case when v_next > now() then v_next end);
end;
$$;
revoke all on function public.get_username_change_status() from public, anon;
grant execute on function public.get_username_change_status() to authenticated;

-- A consulta do cadastro também enxerga o @ reservado.
create or replace function public.check_username_availability(p_username text)
returns table (
  username text,
  valid boolean,
  available boolean,
  reason text
)
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  v_username text := public.normalize_username(p_username);
  v_reserved boolean := public.is_reserved_username(p_username);
  v_taken boolean;
begin
  if v_reserved then
    return query select v_username, false, false, 'reserved';
    return;
  end if;

  if not public.is_valid_username(v_username) then
    return query select v_username, false, false, 'invalid_format';
    return;
  end if;

  select exists (
    select 1
    from public.user_profiles p
    where p.username = v_username
  ) or private.username_held(v_username, (select auth.uid())) into v_taken;

  return query
  select
    v_username,
    true,
    not v_taken,
    case when v_taken then 'taken' else 'available' end;
end;
$$;

revoke all on function public.check_username_availability(text) from public;
grant execute on function public.check_username_availability(text) to anon, authenticated, service_role;
