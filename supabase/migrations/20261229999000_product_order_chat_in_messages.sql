-- A conversa do problema passa a ser uma conversa normal, aberta em Mensagens.
-- O vínculo fica no pedido (só o servidor grava), para ninguém apontar a equipe para outra conversa.
-- Reversão: drop function public.open_product_order_conversation(uuid); recriar product_order_messages e suas funções
--           (20261229998000); alter table public.product_orders drop column conversation_id.
begin;

alter table public.product_orders add column conversation_id uuid references public.conversations(id) on delete set null;
create index product_orders_conversation_idx on public.product_orders (conversation_id);

create function public.open_product_order_conversation(p_order_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order public.product_orders; v_id uuid; v_items text;
begin
  select * into v_order from public.product_orders
   where id = p_order_id and v_actor in (buyer_id, seller_id)
     and exists (select 1 from public.users where id = v_actor and status = 'active')
   for update;
  if not found then raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE'; end if;
  if v_order.conversation_id is not null then return v_order.conversation_id; end if;
  if v_order.status <> 'paid' or v_order.refund_requested_at is null then
    raise exception using errcode = 'P0001', message = 'DOKE_CHAT_NOT_AVAILABLE';
  end if;
  select string_agg(i.quantity || ' × ' || i.name, ', ' order by i.line) into v_items
    from public.product_order_items i where i.order_id = v_order.id;
  insert into public.conversations (client_id, professional_id, metadata)
  values (v_order.buyer_id, v_order.seller_id, jsonb_build_object('lastSeen', left('Pedido: ' || v_items, 80)))
  returning id into v_id;
  update public.product_orders set conversation_id = v_id where id = v_order.id;
  return v_id;
end $$;

drop function public.send_product_order_message(uuid, text);
drop function public.list_product_order_messages(uuid);
drop table public.product_order_messages;

-- A equipe só lê o texto da conversa, e só depois do pedido de ajuda.
create function public.list_product_order_messages(p_order_id uuid)
returns table (body text, author_username text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.product_orders o join public.users u on u.id = auth.uid() and u.status = 'active'
       where o.id = p_order_id and u.role = 'admin' and o.team_requested_at is not null) then
    raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE';
  end if;
  return query
    select case when m.status = 'removed' then 'Mensagem apagada' else coalesce(nullif(m.body, ''), 'Anexo') end,
           p.username::text, m.created_at
      from public.product_orders o
      join public.messages m on m.conversation_id = o.conversation_id
      left join public.user_profiles p on p.user_id = m.sender_id
     where o.id = p_order_id
     order by m.created_at
     limit 200;
end $$;

revoke all on function public.open_product_order_conversation(uuid), public.list_product_order_messages(uuid) from public, anon;
grant execute on function public.open_product_order_conversation(uuid), public.list_product_order_messages(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
