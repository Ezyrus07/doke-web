-- Aluguel aceito ganha uma conversa normal em Mensagens, para combinar a retirada.
-- O vínculo fica no pedido (só o servidor grava), para ninguém ligar o pedido a outra conversa.
-- Reversão: drop function public.open_rental_conversation(uuid); alter table public.rental_requests drop column conversation_id.
begin;

alter table public.rental_requests add column conversation_id uuid references public.conversations(id) on delete set null;
create index rental_requests_conversation_idx on public.rental_requests (conversation_id);

create function public.open_rental_conversation(p_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_request public.rental_requests; v_id uuid;
begin
  -- Só quem pediu e o dono do item; o pedido fica travado para os dois não abrirem duas conversas.
  select * into v_request from public.rental_requests
   where id = p_id and v_actor in (renter_id, owner_id)
     and exists (select 1 from public.users where id = v_actor and status = 'active')
   for update;
  if not found then raise exception using errcode = '42501', message = 'DOKE_RENTAL_NOT_AVAILABLE'; end if;
  if v_request.conversation_id is not null then return v_request.conversation_id; end if;
  if v_request.status <> 'accepted' then raise exception using errcode = 'P0001', message = 'DOKE_CHAT_NOT_AVAILABLE'; end if;
  insert into public.conversations (client_id, professional_id, metadata)
  values (v_request.renter_id, v_request.owner_id, jsonb_build_object('lastSeen', left('Aluguel: ' || v_request.item_name, 80)))
  returning id into v_id;
  update public.rental_requests set conversation_id = v_id where id = v_request.id;
  return v_id;
end $$;

revoke all on function public.open_rental_conversation(uuid) from public, anon;
grant execute on function public.open_rental_conversation(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
