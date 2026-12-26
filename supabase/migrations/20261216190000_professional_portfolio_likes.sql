-- Curtidas. Cada um só enxerga e desfaz as próprias; o público vê apenas o total.
create table public.professional_portfolio_likes (
  post_id uuid not null references public.professional_portfolio_posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

alter table public.professional_portfolio_likes enable row level security;
revoke all on public.professional_portfolio_likes from anon, authenticated;
grant select, delete on public.professional_portfolio_likes to authenticated;
grant insert (post_id) on public.professional_portfolio_likes to authenticated;

create policy portfolio_likes_own_read on public.professional_portfolio_likes
  for select to authenticated using (user_id = (select auth.uid()));
create policy portfolio_likes_own_add on public.professional_portfolio_likes
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.users u where u.id = (select auth.uid()) and u.status = 'active')
  );
create policy portfolio_likes_own_remove on public.professional_portfolio_likes
  for delete to authenticated using (user_id = (select auth.uid()));

create function public.portfolio_like_count(p_post uuid) returns integer
language sql stable security definer set search_path = ''
as $$ select count(*)::integer from public.professional_portfolio_likes where post_id = p_post $$;
revoke all on function public.portfolio_like_count(uuid) from public;
grant execute on function public.portfolio_like_count(uuid) to anon, authenticated;
