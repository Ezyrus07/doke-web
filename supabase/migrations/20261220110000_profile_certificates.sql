-- Kontrat — certificados do perfil: informados pelo profissional, sem conferência da Kontrat.
-- Todos veem; só o dono (profissional verificado, como nas publicações) envia e apaga.
-- Reversão: drop table public.professional_certificates; drop das políticas professional_certificate*
--           e, depois de esvaziar, remoção do bucket professional-certificates.
begin;

create table public.professional_certificates (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  issuer text not null check (char_length(btrim(issuer)) between 1 and 120),
  year smallint not null check (year between 1950 and 2100),
  created_at timestamptz not null default now()
);
create index professional_certificates_owner_idx on public.professional_certificates (professional_id, year desc);

-- Teto de 20 por profissional.
create function private.certificate_count(p_professional_id uuid) returns bigint
language sql stable security definer set search_path = ''
as $$ select count(*) from public.professional_certificates c where c.professional_id = p_professional_id $$;
revoke all on function private.certificate_count(uuid) from public, anon;
grant execute on function private.certificate_count(uuid) to authenticated;

alter table public.professional_certificates enable row level security;
revoke all on public.professional_certificates from public, anon, authenticated;
grant select on public.professional_certificates to anon, authenticated;
grant insert (id, professional_id, title, issuer, year), delete on public.professional_certificates to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('professional-certificates', 'professional-certificates', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp']);

create policy professional_certificates_read on public.professional_certificates
  for select to anon, authenticated using (true);

create policy professional_certificates_add on public.professional_certificates
  for insert to authenticated with check (
    professional_id = (select auth.uid())
    and private.certificate_count(professional_id) < 20
    and exists (select 1 from public.professional_profiles p
      where p.user_id = professional_id and p.setup_status = 'active' and p.verification_status = 'verified')
    and exists (select 1 from storage.objects o where o.bucket_id = 'professional-certificates'
      and o.name = professional_certificates.professional_id::text || '/' || professional_certificates.id::text)
  );

create policy professional_certificates_remove on public.professional_certificates
  for delete to authenticated using (professional_id = (select auth.uid()));

create policy professional_certificate_files_read on storage.objects
  for select to anon, authenticated using (
    bucket_id = 'professional-certificates'
    and ((storage.foldername(name))[1] = (select auth.uid())::text
      or exists (select 1 from public.professional_certificates c
        where name = c.professional_id::text || '/' || c.id::text))
  );

create policy professional_certificate_files_upload on storage.objects
  for insert to authenticated with check (
    bucket_id = 'professional-certificates'
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.professional_profiles p
      where p.user_id = (select auth.uid()) and p.setup_status = 'active' and p.verification_status = 'verified')
  );

create policy professional_certificate_files_remove on storage.objects
  for delete to authenticated using (
    bucket_id = 'professional-certificates' and (storage.foldername(name))[1] = (select auth.uid())::text
  );

notify pgrst, 'reload schema';
commit;
