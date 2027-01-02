-- Até 4 fotos por publicação, ou duas marcadas como antes e depois.
-- A primeira continua em "dono/publicação"; as outras em "dono/publicação-2" a "-4".
alter table public.professional_portfolio_posts
  add column photo_count smallint not null default 1 check (photo_count between 1 and 4),
  add column before_after boolean not null default false,
  add constraint portfolio_before_after_pair check (not before_after or photo_count = 2);

grant insert (photo_count, before_after) on public.professional_portfolio_posts to authenticated;

drop policy portfolio_photos_read on storage.objects;
create policy portfolio_photos_read on storage.objects
  for select to anon, authenticated using (
    bucket_id = 'professional-portfolio'
    and ((storage.foldername(name))[1] = (select auth.uid())::text
      or exists (select 1 from public.professional_portfolio_posts p
        where name = p.professional_id::text || '/' || p.id::text
           or name like p.professional_id::text || '/' || p.id::text || '-_'))
  );

drop policy portfolio_photos_upload on storage.objects;
create policy portfolio_photos_upload on storage.objects
  for insert to authenticated with check (
    bucket_id = 'professional-portfolio'
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(-[2-4])?$'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.professional_profiles p
      where p.user_id = (select auth.uid()) and p.setup_status = 'active'
        and p.verification_status = 'verified')
  );
