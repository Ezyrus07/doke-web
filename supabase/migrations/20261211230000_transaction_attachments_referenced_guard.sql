-- Anexos de conversa: arquivo já anexado a uma mensagem não pode ser trocado nem apagado pelo dono.
--
-- Contexto: as políticas transaction_attachments_owner_update/owner_delete deixam o dono
-- alterar ou apagar o próprio arquivo a qualquer momento. Depois que o servidor grava a
-- mensagem com a referência, isso permitiria deixar a mensagem com um anexo quebrado, ou
-- trocar o conteúdo depois da conferência de tipo e tamanho feita no envio.
--
-- O que muda: as duas políticas passam a exigir também que nenhuma mensagem referencie o
-- caminho do arquivo. Arquivo ainda não anexado (upload que não virou mensagem) continua
-- apagável pelo dono. Leitura e envio não mudam. O índice só acelera a conferência.
--
-- Desfazer:
--   drop policy transaction_attachments_owner_update on storage.objects;
--   drop policy transaction_attachments_owner_delete on storage.objects;
--   create policy transaction_attachments_owner_update on storage.objects for update to authenticated
--     using (bucket_id = 'transaction-attachments' and owner_id = (select auth.uid())::text
--            and private.can_access_transaction_attachment(name)
--            and (storage.foldername(name))[3] = (select auth.uid())::text)
--     with check (bucket_id = 'transaction-attachments' and owner_id = (select auth.uid())::text
--            and private.can_access_transaction_attachment(name)
--            and (storage.foldername(name))[3] = (select auth.uid())::text);
--   create policy transaction_attachments_owner_delete on storage.objects for delete to authenticated
--     using (bucket_id = 'transaction-attachments' and owner_id = (select auth.uid())::text
--            and private.can_access_transaction_attachment(name)
--            and (storage.foldername(name))[3] = (select auth.uid())::text);
--   drop function private.transaction_attachment_is_referenced(text);
--   drop index if exists public.idx_messages_attachments_paths;

create index if not exists idx_messages_attachments_paths
  on public.messages using gin (attachments jsonb_path_ops);

create or replace function private.transaction_attachment_is_referenced(object_name text)
returns boolean
language sql
stable
security definer
set search_path to pg_catalog
as $function$
  select exists (
    select 1
      from public.messages message_row
     where message_row.attachments @> pg_catalog.jsonb_build_array(
             pg_catalog.jsonb_build_object('path', object_name))
  );
$function$;

revoke all on function private.transaction_attachment_is_referenced(text) from public, anon;
grant execute on function private.transaction_attachment_is_referenced(text) to authenticated, service_role;

drop policy if exists transaction_attachments_owner_update on storage.objects;
create policy transaction_attachments_owner_update
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'transaction-attachments'
    and owner_id = (select auth.uid())::text
    and private.can_access_transaction_attachment(name)
    and (storage.foldername(name))[3] = (select auth.uid())::text
    and not private.transaction_attachment_is_referenced(name)
  )
  with check (
    bucket_id = 'transaction-attachments'
    and owner_id = (select auth.uid())::text
    and private.can_access_transaction_attachment(name)
    and (storage.foldername(name))[3] = (select auth.uid())::text
    and not private.transaction_attachment_is_referenced(name)
  );

drop policy if exists transaction_attachments_owner_delete on storage.objects;
create policy transaction_attachments_owner_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'transaction-attachments'
    and owner_id = (select auth.uid())::text
    and private.can_access_transaction_attachment(name)
    and (storage.foldername(name))[3] = (select auth.uid())::text
    and not private.transaction_attachment_is_referenced(name)
  );
