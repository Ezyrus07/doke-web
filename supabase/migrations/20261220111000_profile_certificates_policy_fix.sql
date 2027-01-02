-- Kontrat — certificados: a regra de envio olhava storage.objects, cuja regra de leitura olha a tabela
-- de certificados (recursão). A conferência da foto passa a ser uma função que não reaplica as regras.
-- Reversão: não há o que voltar; a regra anterior não permitia enviar.
begin;

create function private.certificate_file_exists(p_path text) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from storage.objects o where o.bucket_id = 'professional-certificates' and o.name = p_path) $$;
revoke all on function private.certificate_file_exists(text) from public, anon;
grant execute on function private.certificate_file_exists(text) to authenticated;

drop policy professional_certificates_add on public.professional_certificates;
create policy professional_certificates_add on public.professional_certificates
  for insert to authenticated with check (
    professional_id = (select auth.uid())
    and private.certificate_count(professional_id) < 20
    and exists (select 1 from public.professional_profiles p
      where p.user_id = professional_id and p.setup_status = 'active' and p.verification_status = 'verified')
    and private.certificate_file_exists(professional_id::text || '/' || id::text)
  );

notify pgrst, 'reload schema';
commit;
