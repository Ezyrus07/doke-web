create table public.professional_portfolio_posts (
  id uuid primary key,
  professional_id uuid not null references public.professional_profiles(user_id) on delete cascade,
  description text not null check (char_length(btrim(description)) between 1 and 500),
  published_at timestamptz not null default now()
);

create index professional_portfolio_posts_profile_idx
  on public.professional_portfolio_posts (professional_id, published_at desc, id desc);

alter table public.professional_portfolio_posts enable row level security;
revoke all on public.professional_portfolio_posts from anon, authenticated;
grant select on public.professional_portfolio_posts to anon, authenticated;
grant insert (id, professional_id, description) on public.professional_portfolio_posts to authenticated;

create policy portfolio_posts_read on public.professional_portfolio_posts
  for select to anon, authenticated using (true);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('professional-portfolio', 'professional-portfolio', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp']);

create policy portfolio_photos_read on storage.objects
  for select to anon, authenticated using (
    bucket_id = 'professional-portfolio'
    and ((storage.foldername(name))[1] = (select auth.uid())::text
      or exists (select 1 from public.professional_portfolio_posts p
        where name = p.professional_id::text || '/' || p.id::text))
  );

create policy portfolio_photos_upload on storage.objects
  for insert to authenticated with check (
    bucket_id = 'professional-portfolio'
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.professional_profiles p
      where p.user_id = (select auth.uid()) and p.setup_status = 'active'
        and p.verification_status = 'verified')
  );

create policy portfolio_posts_publish on public.professional_portfolio_posts
  for insert to authenticated with check (
    professional_id = (select auth.uid())
    and exists (select 1 from public.professional_profiles p
      where p.user_id = professional_id and p.setup_status = 'active'
        and p.verification_status = 'verified')
    and exists (select 1 from storage.objects o
      where o.bucket_id = 'professional-portfolio'
        and o.name = professional_portfolio_posts.professional_id::text || '/' || professional_portfolio_posts.id::text)
  );
