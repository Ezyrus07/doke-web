-- Kontrat — chamados: arquivo só entra em chamado aberto (achado da revisão de segurança).
-- Antes, dono e equipe ainda conseguiam gravar arquivo num chamado encerrado, sem ele aparecer na conversa.
-- A leitura não muda. Reversão: recriar support_attachments_upload (20261219220000).
begin;

drop policy support_attachments_upload on storage.objects;
create policy support_attachments_upload on storage.objects
  for insert to authenticated with check (
    bucket_id = 'support-attachments'
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}$'
    and (storage.foldername(objects.name))[2] = (select auth.uid())::text
    and private.can_see_ticket((storage.foldername(objects.name))[1])
    -- A tabela é fechada para quem chama: a situação vem pela função, que confere o acesso.
    and public.get_support_ticket(((storage.foldername(objects.name))[1])::uuid) ->> 'status' <> 'closed'
  );

commit;
