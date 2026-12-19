-- Seguir profissionais. Cada um só enxerga e desfaz o que ele mesmo segue; o público vê só as contagens.
-- Rollback: drop function public.follow_counts(uuid); drop table public.professional_follows;
begin;

create table public.professional_follows (
  professional_id uuid not null references public.users(id) on delete cascade,
  follower_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (professional_id, follower_id),
  check (professional_id <> follower_id)
);
create index professional_follows_follower on public.professional_follows (follower_id, created_at desc);

create function private.is_followable_professional(p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.professional_profiles p where p.user_id = p_user and p.setup_status = 'active') $$;
revoke all on function private.is_followable_professional(uuid) from public, anon;
grant execute on function private.is_followable_professional(uuid) to authenticated;

alter table public.professional_follows enable row level security;
revoke all on public.professional_follows from anon, authenticated;
grant select, delete on public.professional_follows to authenticated;
grant insert (professional_id) on public.professional_follows to authenticated;

create policy professional_follows_own_read on public.professional_follows
  for select to authenticated using (follower_id = (select auth.uid()));
create policy professional_follows_own_add on public.professional_follows
  for insert to authenticated with check (
    follower_id = (select auth.uid())
    and exists (select 1 from public.users u where u.id = (select auth.uid()) and u.status = 'active')
    and private.is_followable_professional(professional_id)
  );
create policy professional_follows_own_remove on public.professional_follows
  for delete to authenticated using (follower_id = (select auth.uid()));

create function public.follow_counts(p_user uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'followers', (select count(*) from public.professional_follows where professional_id = p_user),
    'following', (select count(*) from public.professional_follows where follower_id = p_user))
$$;
revoke all on function public.follow_counts(uuid) from public;
grant execute on function public.follow_counts(uuid) to anon, authenticated;

commit;
