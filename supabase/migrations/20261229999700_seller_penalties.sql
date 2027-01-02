-- Punição de quem vende: conta só quando a equipe decide a favor do cliente.
-- 1ª e 2ª vez avisam; a 3ª em 90 dias pausa produtos e anúncios até a equipe liberar.
-- Só acrescenta tabelas, funções e gatilhos, e can_sell_products passa a negar quem está pausado.
-- Reversão: recriar can_sell_products sem is_suspended; drop dos gatilhos, funções e das duas tabelas.
begin;

create table public.seller_penalties (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  source text not null check (source in ('product', 'service')),
  source_id uuid not null,
  created_at timestamptz not null default now(),
  lifted_at timestamptz,
  unique (source, source_id)
);
create index seller_penalties_user_idx on public.seller_penalties (user_id);

create table public.seller_suspensions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  -- Anúncios que a pausa tirou do ar, para voltarem na liberação.
  paused_services uuid[] not null default '{}',
  lifted_at timestamptz,
  lifted_by uuid references public.users(id) on delete set null
);
create unique index seller_suspensions_open_idx on public.seller_suspensions (user_id) where lifted_at is null;

create function private.is_platform_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.users where id = auth.uid() and role = 'admin' and status = 'active') $$;
create function private.is_suspended(p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.seller_suspensions where user_id = p_user and lifted_at is null) $$;
revoke all on function private.is_platform_admin(), private.is_suspended(uuid) from public, anon;
grant execute on function private.is_platform_admin() to authenticated;

-- Cada um vê só o que é seu; a equipe vê tudo. Ninguém grava direto.
alter table public.seller_penalties enable row level security;
alter table public.seller_suspensions enable row level security;
revoke all on public.seller_penalties, public.seller_suspensions from public, anon, authenticated;
grant select on public.seller_penalties, public.seller_suspensions to authenticated;
create policy seller_penalties_read on public.seller_penalties for select to authenticated
  using (user_id = (select auth.uid()) or private.is_platform_admin());
create policy seller_suspensions_read on public.seller_suspensions for select to authenticated
  using (user_id = (select auth.uid()) or private.is_platform_admin());

create or replace function public.can_sell_products(p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.users u
    join public.professional_profiles p on p.user_id = u.id
   where u.id = p_user_id and u.status = 'active' and p.setup_status = 'active')
    and not private.is_suspended(p_user_id)
$$;

create function private.add_seller_penalty(p_user uuid, p_source text, p_source_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_count integer; v_paused uuid[]; v_title text; v_body text;
begin
  perform 1 from public.users where id = p_user for no key update;
  insert into public.seller_penalties (user_id, source, source_id) values (p_user, p_source, p_source_id)
    on conflict (source, source_id) do nothing;
  if not found or private.is_suspended(p_user) then return; end if;
  select count(*) into v_count from public.seller_penalties
   where user_id = p_user and lifted_at is null and created_at > now() - interval '90 days';
  if v_count >= 3 then
    with paused as (update public.services set status = 'paused', updated_at = now()
      where professional_id = p_user and status = 'published' returning id)
    select coalesce(array_agg(id), '{}') into v_paused from paused;
    insert into public.seller_suspensions (user_id, paused_services) values (p_user, v_paused);
    v_title := 'Produtos e anúncios pausados';
    v_body := 'A equipe decidiu 3 vezes a favor do cliente em 90 dias. Eles voltam depois da análise da equipe.';
  else
    v_title := 'Você recebeu um aviso';
    v_body := 'A equipe decidiu a favor do cliente. Aviso ' || v_count || ' de 3 em 90 dias; no 3º, produtos e anúncios são pausados.';
  end if;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (p_user, null, 'product_order', 'system', v_title, v_body, 'perfil-profissional.html#profile-products', 'Ver perfil');
end $$;

create function private.penalize_product_refund() returns trigger
language plpgsql security definer set search_path = ''
as $$ begin perform private.add_seller_penalty(new.seller_id, 'product', new.id); return null; end $$;
-- Só conta o reembolso feito pela própria decisão (mesma transação). O que quem vende faz por conta própria não conta.
create trigger product_order_penalty after update of status on public.product_orders for each row
  when (new.status = 'refunded' and old.status <> 'refunded' and new.team_decided_at = now())
  execute function private.penalize_product_refund();

create function private.penalize_service_dispute() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.users where id = new.resolved_by and role in ('admin', 'support')) then
    perform private.add_seller_penalty(new.professional_id, 'service', new.id);
  end if;
  return null;
end $$;
create trigger payment_dispute_penalty after update of status on public.payment_disputes for each row
  when (new.status = 'refunded' and old.status is distinct from 'refunded')
  execute function private.penalize_service_dispute();

-- Pausado não publica anúncio. Uma aprovação da moderação fica guardada para a liberação.
create function private.hold_suspended_service() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_suspended(new.professional_id) then return new; end if;
  -- Quem está pausado não reativa o próprio anúncio; a moderação (outra pessoa) pode aprovar.
  if auth.uid() = new.professional_id or coalesce(current_setting('doke.service_moderation_apply', true), '') <> 'on' then
    raise exception using errcode = '42501', message = 'DOKE_SELLER_SUSPENDED';
  end if;
  new.status := 'paused';
  update public.seller_suspensions set paused_services = array_append(paused_services, new.id)
   where user_id = new.professional_id and lifted_at is null and not new.id = any (paused_services);
  return new;
end $$;
create trigger services_hold_suspended before update of status on public.services for each row
  when (new.status = 'published' and old.status is distinct from 'published')
  execute function private.hold_suspended_service();

create function public.list_seller_penalties()
returns table (user_id uuid, username text, warnings integer, suspended_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_platform_admin() then raise exception using errcode = '42501', message = 'DOKE_PENALTY_NOT_ALLOWED'; end if;
  return query
    select p.user_id, pr.username::text,
      (count(*) filter (where p.lifted_at is null and p.created_at > now() - interval '90 days'))::integer, s.created_at
    from public.seller_penalties p
    left join public.user_profiles pr on pr.user_id = p.user_id
    left join public.seller_suspensions s on s.user_id = p.user_id and s.lifted_at is null
    group by p.user_id, pr.username, s.created_at
    having s.created_at is not null or count(*) filter (where p.lifted_at is null and p.created_at > now() - interval '90 days') > 0
    order by s.created_at desc nulls last, 3 desc;
end $$;

create function public.lift_seller_suspension(p_user_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_services uuid[];
begin
  if not private.is_platform_admin() or p_user_id = auth.uid() then
    raise exception using errcode = '42501', message = 'DOKE_PENALTY_NOT_ALLOWED';
  end if;
  update public.seller_suspensions set lifted_at = now(), lifted_by = auth.uid()
   where user_id = p_user_id and lifted_at is null returning paused_services into v_services;
  if not found then raise exception using errcode = 'P0001', message = 'DOKE_PENALTY_NOT_SUSPENDED'; end if;
  -- A liberação zera a contagem.
  update public.seller_penalties set lifted_at = now() where user_id = p_user_id and lifted_at is null;
  update public.services set status = 'published', updated_at = now()
   where id = any (v_services) and professional_id = p_user_id and status = 'paused';
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (p_user_id, auth.uid(), 'product_order', 'system', 'Produtos e anúncios liberados',
          'A equipe analisou e eles voltaram.', 'perfil-profissional.html#profile-products', 'Ver perfil');
end $$;

revoke all on function private.add_seller_penalty(uuid, text, uuid), private.penalize_product_refund(),
  private.penalize_service_dispute(), private.hold_suspended_service(),
  public.list_seller_penalties(), public.lift_seller_suspension(uuid) from public, anon, authenticated;
grant execute on function public.list_seller_penalties(), public.lift_seller_suspension(uuid) to authenticated;
commit;
