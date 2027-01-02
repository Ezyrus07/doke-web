begin;

-- Message uploads use the server-owned transaction attachment lifecycle.
-- Preserve participant reads of historical metadata and retire browser writes.
revoke insert, update, delete on table public.message_attachments from public, anon, authenticated;
drop policy if exists message_attachments_sender_insert on public.message_attachments;
drop policy if exists message_attachments_sender_delete on public.message_attachments;

-- Storage policies now use the private lifecycle helpers. Remove any leftover
-- public entry point without cascading to policies in an older schema.
drop function if exists public.can_access_transaction_attachment(text);

commit;
