-- Quem envia uma mensagem não escolhe a data, o estado nem a leitura dela.
-- Sem isto, um participante gravava direto pela API uma mensagem com data antiga (o histórico
-- serve de prova em contestação) ou já marcada como lida (o outro lado não recebia aviso).
-- Anexos continuam como estão: a API grava mensagens com a sessão do próprio usuário.
-- Rollback: drop trigger trg_messages_server_stamp on public.messages;
--           drop function private.stamp_user_message();
begin;

create or replace function private.stamp_user_message()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.created_at := now();
    new.status := 'sent';
    new.read_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.stamp_user_message() from public;

drop trigger if exists trg_messages_server_stamp on public.messages;
create trigger trg_messages_server_stamp
before insert on public.messages
for each row execute function private.stamp_user_message();

commit;
