-- Cartões de proposta, cobrança e decisão são mensagens que só o servidor grava. Um participante
-- conseguia inserir uma com tipo e valor inventados.
-- Permissões: sem mudança nas políticas; o gatilho só limita o que o navegador grava. As funções
-- do servidor (security definer e service_role) não são afetadas.
-- Rollback: drop trigger trg_messages_type_server_only on public.messages;
--           drop function private.guard_message_type();
begin;

create or replace function private.guard_message_type()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if current_user in ('authenticated', 'anon')
     and (coalesce(new.message_type, 'text') <> 'text' or coalesce(new.metadata, '{}'::jsonb) <> '{}'::jsonb) then
    raise exception using errcode = '42501', message = 'DOKE_MESSAGE_TYPE_SERVER_ONLY';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_messages_type_server_only on public.messages;
create trigger trg_messages_type_server_only
before insert on public.messages
for each row execute function private.guard_message_type();

commit;
