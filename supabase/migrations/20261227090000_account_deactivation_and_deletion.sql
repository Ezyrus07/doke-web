begin;

-- Desativar (tem volta) e excluir (não tem) a própria conta. A linha de public.users nunca é
-- apagada: pedidos, pagamentos, avaliações e mensagens também pertencem à outra pessoa.
alter table public.users drop constraint users_status_check;
alter table public.users add constraint users_status_check
  check (status in ('active', 'pending', 'suspended', 'banned', 'deactivated', 'deleted'));

-- Sem política: só as funções abaixo leem e gravam.
create table if not exists private.account_deactivations (
  user_id uuid primary key references public.users(id) on delete cascade,
  paused_service_ids uuid[] not null default '{}',
  deactivated_at timestamptz not null default now()
);
alter table private.account_deactivations enable row level security;
revoke all on table private.account_deactivations from public, anon, authenticated;

create or replace function private.account_closure_blockers(p_user uuid, p_deleting boolean)
returns text[]
language sql stable security definer set search_path = ''
as $$
  select array_remove(array[
    case when exists (select 1 from public.orders o where p_user in (o.client_id, o.professional_id)
      and o.status in ('requested', 'quoted', 'accepted', 'scheduled', 'in_progress', 'disputed')) then 'open_orders' end,
    case when exists (select 1 from public.payments p where p_user in (p.client_id, p.professional_id)
      and p.status in ('processing', 'held')) then 'held_money' end,
    case when exists (select 1 from public.payment_disputes d where p_user in (d.client_id, d.professional_id)
      and d.status in ('open', 'responded', 'under_review')) then 'open_dispute' end,
    case when p_deleting and (
      exists (select 1 from public.wallets w where w.user_id = p_user and (w.balance_cents > 0 or w.pending_cents > 0))
      or exists (select 1 from public.withdrawals x where x.wallet_user_id = p_user and x.status in ('requested', 'processing', 'approved'))
      or exists (select 1 from public.wallet_receivables r where r.professional_id = p_user and r.status in ('scheduled', 'pending', 'blocked'))
    ) then 'wallet_balance' end,
    case when p_deleting and exists (select 1 from public.communities c where c.owner_id = p_user
      and exists (select 1 from public.community_members m where m.community_id = c.id and m.user_id <> p_user)) then 'owns_community' end
  ], null);
$$;

-- Trava a linha da conta e só deixa seguir quem é cliente ou profissional sem bloqueio da equipe.
create or replace function private.require_closable_account()
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_status text;
begin
  if v_actor is null then
    raise exception using errcode = '28000', message = 'DOKE_ACCOUNT_AUTH_REQUIRED';
  end if;
  select role, status into v_role, v_status from public.users where id = v_actor for update;
  if v_role not in ('client', 'professional') or v_status not in ('active', 'pending', 'deactivated') or v_status is null then
    raise exception using errcode = '42501', message = 'DOKE_ACCOUNT_CLOSURE_FORBIDDEN';
  end if;
  return v_actor;
end;
$$;

create or replace function public.get_account_closure_state()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception using errcode = '28000', message = 'DOKE_ACCOUNT_AUTH_REQUIRED';
  end if;
  return jsonb_build_object(
    'status', (select status from public.users where id = v_actor),
    'deactivateBlockers', to_jsonb(private.account_closure_blockers(v_actor, false)),
    'deleteBlockers', to_jsonb(private.account_closure_blockers(v_actor, true))
  );
end;
$$;

create or replace function public.deactivate_my_account()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_closable_account();
  v_blockers text[];
  v_services uuid[];
begin
  if (select status from public.users where id = v_actor) = 'deactivated' then
    return jsonb_build_object('status', 'deactivated');
  end if;
  v_blockers := private.account_closure_blockers(v_actor, false);
  if cardinality(v_blockers) > 0 then
    raise exception using errcode = 'P0001', message = 'DOKE_ACCOUNT_HAS_OPEN_ITEMS', detail = array_to_string(v_blockers, ',');
  end if;

  select coalesce(array_agg(id), '{}') into v_services
  from public.services where professional_id = v_actor and status = 'published';
  perform set_config('doke.service_moderation_apply', 'on', true);
  update public.services set status = 'paused', updated_at = now() where id = any (v_services);

  insert into private.account_deactivations (user_id, paused_service_ids) values (v_actor, v_services)
  on conflict (user_id) do update set paused_service_ids = excluded.paused_service_ids, deactivated_at = now();
  update public.users set status = 'deactivated', updated_at = now() where id = v_actor;
  delete from auth.sessions where user_id = v_actor;
  return jsonb_build_object('status', 'deactivated');
end;
$$;

create or replace function public.reactivate_my_account()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_services uuid[];
begin
  if v_actor is null then
    raise exception using errcode = '28000', message = 'DOKE_ACCOUNT_AUTH_REQUIRED';
  end if;
  -- Só desfaz a desativação feita pela própria pessoa: suspensão e banimento não passam aqui.
  update public.users set status = 'active', updated_at = now() where id = v_actor and status = 'deactivated';
  if not found then
    return jsonb_build_object('reactivated', false);
  end if;
  select paused_service_ids into v_services from private.account_deactivations where user_id = v_actor;
  perform set_config('doke.service_moderation_apply', 'on', true);
  update public.services set status = 'published', updated_at = now()
  where id = any (coalesce(v_services, '{}')) and professional_id = v_actor and status = 'paused'
    and approved_version_id is not null and moderation_status <> 'suspended';
  delete from private.account_deactivations where user_id = v_actor;
  return jsonb_build_object('reactivated', true);
end;
$$;

create or replace function public.delete_my_account(p_confirmation text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := private.require_closable_account();
  v_blockers text[];
  v_signed_in timestamptz;
begin
  if lower(btrim(coalesce(p_confirmation, ''))) <> 'excluir minha conta' then
    raise exception using errcode = '22023', message = 'DOKE_ACCOUNT_CONFIRMATION_REQUIRED';
  end if;
  select last_sign_in_at into v_signed_in from auth.users where id = v_actor;
  if v_signed_in is null or v_signed_in < now() - interval '10 minutes' then
    raise exception using errcode = '42501', message = 'DOKE_ACCOUNT_PASSWORD_REQUIRED';
  end if;
  v_blockers := private.account_closure_blockers(v_actor, true);
  if cardinality(v_blockers) > 0 then
    raise exception using errcode = 'P0001', message = 'DOKE_ACCOUNT_HAS_OPEN_ITEMS', detail = array_to_string(v_blockers, ',');
  end if;

  perform set_config('doke.service_moderation_apply', 'on', true);
  update public.services set status = 'removed', updated_at = now() where professional_id = v_actor;

  delete from public.communities where owner_id = v_actor;
  delete from public.community_members where user_id = v_actor;
  delete from public.professional_portfolio_posts where professional_id = v_actor;
  delete from public.professional_certificates where professional_id = v_actor;
  delete from public.professional_follows f where v_actor::text in (to_jsonb(f) ->> 'follower_id', to_jsonb(f) ->> 'professional_id');
  delete from public.favorites where user_id = v_actor;
  delete from public.notifications where user_id = v_actor;
  delete from public.wallet_bank_accounts b where v_actor::text = to_jsonb(b) ->> 'user_id';
  delete from private.account_deactivations where user_id = v_actor;

  update public.professional_profiles
  set headline = null, setup_payload = '{}'::jsonb, setup_status = 'suspended', updated_at = now()
  where user_id = v_actor;

  -- Sem o histórico de @, a troca abaixo não esbarra no intervalo mínimo entre trocas.
  delete from private.username_changes where user_id = v_actor;
  update public.user_profiles
  set display_name = 'Conta excluída', username = 'conta_' || left(replace(gen_random_uuid()::text, '-', ''), 12),
      avatar_url = null, cover_url = null, city = null, state = null, bio = null, interests = '[]'::jsonb, updated_at = now()
  where user_id = v_actor;
  delete from private.username_changes where user_id = v_actor;

  update public.users set status = 'deleted', email = null, phone = null, settings = '{}'::jsonb, updated_at = now()
  where id = v_actor;

  -- Fecha o acesso e libera o e-mail para um cadastro novo.
  delete from auth.identities where user_id = v_actor;
  delete from auth.sessions where user_id = v_actor;
  delete from auth.mfa_factors where user_id = v_actor;
  delete from auth.one_time_tokens where user_id = v_actor;
  update auth.users
  set email = 'excluida+' || v_actor || '@conta.invalid', phone = null, encrypted_password = '',
      raw_user_meta_data = '{}'::jsonb, email_change = '', phone_change = '', banned_until = 'infinity', updated_at = now()
  where id = v_actor;
  return jsonb_build_object('status', 'deleted');
end;
$$;

revoke all on function private.account_closure_blockers(uuid, boolean) from public, anon, authenticated;
revoke all on function private.require_closable_account() from public, anon, authenticated;
revoke all on function public.get_account_closure_state() from public, anon;
revoke all on function public.deactivate_my_account() from public, anon;
revoke all on function public.reactivate_my_account() from public, anon;
revoke all on function public.delete_my_account(text) from public, anon;
grant execute on function public.get_account_closure_state() to authenticated;
grant execute on function public.deactivate_my_account() to authenticated;
grant execute on function public.reactivate_my_account() to authenticated;
grant execute on function public.delete_my_account(text) to authenticated;

commit;
