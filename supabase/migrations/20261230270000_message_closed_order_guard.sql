-- Pedido cancelado, ou ainda não aceito, não recebe mensagem de quem grava direto no banco. A tela
-- já escondia o campo, mas a política só conferia quem participa da conversa.
-- Permissões: sem mudança nas políticas; o gatilho só limita o que o navegador grava. As funções
-- do servidor (security definer e service_role) continuam gravando os avisos do pedido.
-- Rollback: drop trigger trg_messages_closed_order on public.messages;
--           drop function private.guard_message_closed_order();
begin;

create or replace function private.guard_message_closed_order()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if current_user in ('authenticated', 'anon') and exists (
    select 1
    from public.conversations c
    join public.orders o on o.id = c.order_id
    where c.id = new.conversation_id
      and o.status in ('draft', 'requested', 'cancelled')
  ) then
    raise exception using errcode = '42501', message = 'DOKE_CONVERSATION_ORDER_CLOSED';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_message_closed_order() from public;

drop trigger if exists trg_messages_closed_order on public.messages;
create trigger trg_messages_closed_order
before insert on public.messages
for each row execute function private.guard_message_closed_order();

commit;
