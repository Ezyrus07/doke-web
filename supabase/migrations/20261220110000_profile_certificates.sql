-- Kontrat — certificados do perfil: o admin confere antes de aparecerem para os outros.
-- O dono (profissional verificado, como nas publicações) envia e apaga; visitantes só veem os aprovados.
-- Reversão: drop table public.professional_certificates cascade; drop das funções *certificate* e das políticas professional_certificate*
--           e, depois de esvaziar, remoção do bucket professional-certificates.
begin;

create table public.professional_certificates (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  issuer text not null check (char_length(btrim(issuer)) between 1 and 120),
  year smallint not null check (year between 1950 and 2100),
  created_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_at timestamptz,
  reviewed_by uuid references public.users(id) on delete set null
);
create index professional_certificates_pending_idx on public.professional_certificates (created_at) where status = 'pending';
create index professional_certificates_owner_idx on public.professional_certificates (professional_id, year desc);

-- Teto de 20 por profissional.
create function private.certificate_count(p_professional_id uuid) returns bigint
language sql stable security definer set search_path = ''
as $$ select count(*) from public.professional_certificates c where c.professional_id = p_professional_id $$;
revoke all on function private.certificate_count(uuid) from public, anon;
grant execute on function private.certificate_count(uuid) to authenticated;

alter table public.professional_certificates enable row level security;
revoke all on public.professional_certificates from public, anon, authenticated;
-- reviewed_by fica de fora: quem conferiu não é público. status não se grava direto.
grant select (id, professional_id, title, issuer, year, created_at, status) on public.professional_certificates to anon, authenticated;
grant insert (id, professional_id, title, issuer, year), delete on public.professional_certificates to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('professional-certificates', 'professional-certificates', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp']);

create policy professional_certificates_read on public.professional_certificates
  for select to anon, authenticated using (status = 'approved' or professional_id = (select auth.uid()));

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
      -- A regra da tabela vale aqui: só entrega o que a pessoa pode ver.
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

-- Conferência: só o admin.
create function public.can_review_certificates() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.users u where u.id = auth.uid() and u.status = 'active' and u.role = 'admin')
$$;

create policy professional_certificate_files_review on storage.objects
  for select to authenticated using (bucket_id = 'professional-certificates' and public.can_review_certificates());

create function public.list_pending_certificates()
returns table (id uuid, professional_id uuid, username text, title text, issuer text, year smallint, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.professional_id, p.username, c.title, c.issuer, c.year, c.created_at
    from public.professional_certificates c
    left join public.user_profiles p on p.user_id = c.professional_id
   where c.status = 'pending' and public.can_review_certificates()
   order by c.created_at limit 100
$$;

create function public.review_certificate(p_id uuid, p_approve boolean) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare v_c public.professional_certificates;
begin
  if not public.can_review_certificates() then raise exception 'DOKE_CERTIFICATE_NOT_ALLOWED' using errcode = '42501'; end if;
  update public.professional_certificates c
     set status = case when p_approve then 'approved' else 'rejected' end, reviewed_at = now(), reviewed_by = auth.uid()
   where c.id = p_id and c.status = 'pending' returning * into v_c;
  if not found then raise exception 'DOKE_CERTIFICATE_NOT_FOUND' using errcode = 'P0002'; end if;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_c.professional_id, auth.uid(), 'certificate_review', 'system',
          case when p_approve then 'Certificado aprovado' else 'Certificado recusado' end,
          case when p_approve then '"' || v_c.title || '" já aparece no seu perfil.'
               else '"' || v_c.title || '" não foi aprovado. Confira a foto e os dados e envie de novo.' end,
          'perfil-profissional.html#profile-certificates', 'Ver certificados');
end $$;

-- Avisa o admin de que há certificado esperando (um aviso não lido basta).
create function private.notify_certificate_pending() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  select u.id, new.professional_id, 'certificate_pending', 'system', 'Certificado para conferir',
         'Há certificado esperando aprovação.', 'admin.html', 'Abrir admin'
    from public.users u
   where u.role = 'admin' and u.status = 'active' and u.id <> new.professional_id
     and not exists (select 1 from public.notifications n
       where n.user_id = u.id and n.type = 'certificate_pending' and n.read_at is null);
  return new;
end $$;
revoke all on function private.notify_certificate_pending() from public, anon, authenticated;
create trigger professional_certificates_notify after insert on public.professional_certificates
  for each row execute function private.notify_certificate_pending();

revoke all on function public.can_review_certificates() from public, anon, authenticated;
revoke all on function public.list_pending_certificates() from public, anon, authenticated;
revoke all on function public.review_certificate(uuid, boolean) from public, anon, authenticated;
grant execute on function public.can_review_certificates() to authenticated;
grant execute on function public.list_pending_certificates() to authenticated;
grant execute on function public.review_certificate(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
