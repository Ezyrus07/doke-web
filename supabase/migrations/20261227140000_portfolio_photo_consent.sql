-- Foto de serviço aprovado no portfólio: o profissional pede, o cliente autoriza.
create table if not exists public.portfolio_consents (
  order_id uuid primary key references public.orders(id) on delete cascade,
  professional_id uuid not null references public.users(id),
  client_id uuid not null references public.users(id),
  status text not null default 'requested' check (status in ('requested', 'allowed', 'denied')),
  updated_at timestamptz not null default now()
);
alter table public.portfolio_consents enable row level security;
revoke all on public.portfolio_consents from anon, authenticated;
grant select on public.portfolio_consents to authenticated;
create policy portfolio_consents_participants on public.portfolio_consents for select to authenticated
  using ((select auth.uid()) in (professional_id, client_id));

create or replace function public.request_portfolio_photo(p_order_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.portfolio_consents (order_id, professional_id, client_id)
  select o.id, o.professional_id, o.client_id
  from public.orders o join public.order_completions c on c.order_id = o.id
  where o.id = p_order_id and o.professional_id = (select auth.uid())
    and o.status = 'completed' and c.status = 'approved' and c.evidence_path is not null
  on conflict (order_id) do nothing;
  if not found then
    raise exception using errcode = '42501', message = 'DOKE_PORTFOLIO_PHOTO_NOT_AVAILABLE';
  end if;
end;
$$;

create or replace function public.answer_portfolio_photo(p_order_id uuid, p_allow boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.portfolio_consents
  set status = case when p_allow then 'allowed' else 'denied' end, updated_at = now()
  where order_id = p_order_id and client_id = (select auth.uid()) and status = 'requested';
  if not found then
    raise exception using errcode = '42501', message = 'DOKE_PORTFOLIO_PHOTO_NOT_AVAILABLE';
  end if;
end;
$$;

revoke all on function public.request_portfolio_photo(uuid) from public, anon;
revoke all on function public.answer_portfolio_photo(uuid, boolean) from public, anon;
grant execute on function public.request_portfolio_photo(uuid) to authenticated;
grant execute on function public.answer_portfolio_photo(uuid, boolean) to authenticated;

-- A publicação ligada a um pedido leva o selo; só entra com a autorização do cliente.
alter table public.professional_portfolio_posts
  add column if not exists order_id uuid unique references public.orders(id) on delete set null;
grant insert (order_id) on public.professional_portfolio_posts to authenticated;
drop policy if exists portfolio_posts_order_consent on public.professional_portfolio_posts;
create policy portfolio_posts_order_consent on public.professional_portfolio_posts
  as restrictive for insert to authenticated
  with check (order_id is null or exists (select 1 from public.portfolio_consents k
    where k.order_id = professional_portfolio_posts.order_id
      and k.professional_id = (select auth.uid()) and k.status = 'allowed'));
