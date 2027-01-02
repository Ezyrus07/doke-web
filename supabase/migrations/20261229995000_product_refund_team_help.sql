-- Problema em pedido de produto sem acordo: quem comprou chama a equipe, que decide o reembolso e fala com os dois.
-- Reembolso de teste: nenhum dinheiro real se move.
-- Reversão: recriar answer_product_refund (20261229980000) e open_support_ticket (20261223090000); drop das funções novas e das colunas.
begin;

alter table public.product_orders
  add column team_requested_at timestamptz,
  add column team_decided_at timestamptz,
  add column team_decision_reason text check (char_length(team_decision_reason) between 3 and 500);

-- O efeito do reembolso em um lugar só: o estoque volta apenas se o produto não chegou.
create function private.refund_product_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_item record;
begin
  for v_item in select i.variant_id, sum(i.quantity)::integer as quantity
                  from public.product_order_items i join public.product_orders o on o.id = i.order_id
                 where o.id = p_order_id and o.received_at is null group by i.variant_id order by i.variant_id loop
    update public.product_variants set stock = stock + v_item.quantity where id = v_item.variant_id;
  end loop;
  update public.product_orders set status = 'refunded', refunded_at = now(), updated_at = now() where id = p_order_id;
end $$;
revoke all on function private.refund_product_order(uuid) from public, anon, authenticated;

create or replace function public.answer_product_refund(p_order_id uuid, p_accept boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order public.product_orders; v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into v_order from public.product_orders
   where id = p_order_id and seller_id = v_actor
     and exists (select 1 from public.users where id = v_actor and status = 'active')
   for update;
  if not found then raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE'; end if;
  if v_order.status = 'refunded' and p_accept then return; end if;
  if v_order.status <> 'paid' or p_accept is null then
    raise exception using errcode = 'P0001', message = 'DOKE_REFUND_NOT_AVAILABLE';
  end if;

  if p_accept then
    perform private.refund_product_order(v_order.id);
  else
    if v_order.refund_requested_at is null or v_order.refund_declined_at is not null or v_order.team_decided_at is not null then
      raise exception using errcode = 'P0001', message = 'DOKE_REFUND_NOT_AVAILABLE';
    end if;
    if char_length(v_reason) not between 3 and 500 then raise exception using errcode = '22023', message = 'DOKE_REASON_REQUIRED'; end if;
    update public.product_orders set refund_declined_at = now(), refund_declined_reason = v_reason, updated_at = now() where id = v_order.id;
  end if;

  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_order.buyer_id, v_actor, 'product_order', 'system',
          case when p_accept then 'Pedido reembolsado (teste)' else 'Reembolso recusado' end,
          case when p_accept then 'Quem vende reembolsou o pedido. Nenhum valor real foi movimentado.'
               else 'Motivo: ' || v_reason end,
          'produtos.html?ver=pedidos', 'Ver pedido');
end $$;

create function public.request_product_refund_help(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order public.product_orders;
begin
  select * into v_order from public.product_orders
   where id = p_order_id and buyer_id = v_actor
     and exists (select 1 from public.users where id = v_actor and status = 'active')
   for update;
  if not found then raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE'; end if;
  if v_order.team_requested_at is not null then return; end if;
  if v_order.status <> 'paid' or v_order.refund_requested_at is null
     or (v_order.refund_declined_at is null and v_order.refund_requested_at > now() - interval '3 days') then
    raise exception using errcode = 'P0001', message = 'DOKE_REFUND_HELP_NOT_AVAILABLE';
  end if;
  update public.product_orders set team_requested_at = now(), updated_at = now() where id = v_order.id;
  insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
  select u.id, 'product_order', 'system', 'Problema de produto para analisar',
         'Um cliente pediu ajuda da equipe.', 'admin.html', 'Abrir'
    from public.users u where u.role = 'admin' and u.status = 'active';
end $$;

-- Só administrador, e nunca em pedido em que ele é uma das partes.
create function public.list_product_refund_cases()
returns table (order_id uuid, buyer_username text, seller_username text, items text, total_cents integer,
  reason text, declined_reason text, received boolean, requested_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'admin' and u.status = 'active') then
    raise exception using errcode = '42501', message = 'DOKE_REFUND_NOT_ALLOWED';
  end if;
  return query
    select o.id, b.username::text, s.username::text,
           (select string_agg(i.quantity || ' × ' || i.name, ', ' order by i.line) from public.product_order_items i where i.order_id = o.id),
           o.items_cents + coalesce(o.shipping_cents, 0), o.refund_reason, o.refund_declined_reason,
           o.received_at is not null, o.team_requested_at
      from public.product_orders o
      left join public.user_profiles b on b.user_id = o.buyer_id
      left join public.user_profiles s on s.user_id = o.seller_id
     where o.status = 'paid' and o.team_requested_at is not null and o.team_decided_at is null
       and auth.uid() not in (o.buyer_id, o.seller_id)
     order by o.team_requested_at
     limit 50;
end $$;

create function public.decide_product_refund_case(p_order_id uuid, p_accept boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order public.product_orders; v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not exists (select 1 from public.users u where u.id = v_actor and u.role = 'admin' and u.status = 'active') then
    raise exception using errcode = '42501', message = 'DOKE_REFUND_NOT_ALLOWED';
  end if;
  select * into v_order from public.product_orders where id = p_order_id for update;
  if not found or v_actor in (v_order.buyer_id, v_order.seller_id) then
    raise exception using errcode = '42501', message = 'DOKE_REFUND_NOT_ALLOWED';
  end if;
  if v_order.status <> 'paid' or v_order.team_requested_at is null or v_order.team_decided_at is not null or p_accept is null then
    raise exception using errcode = 'P0001', message = 'DOKE_REFUND_NOT_AVAILABLE';
  end if;
  if (not p_accept and v_reason is null) or char_length(v_reason) not between 3 and 500 then
    raise exception using errcode = '22023', message = 'DOKE_REASON_REQUIRED';
  end if;
  update public.product_orders set team_decided_at = now(), team_decision_reason = v_reason, updated_at = now() where id = v_order.id;
  if p_accept then perform private.refund_product_order(v_order.id); end if;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  select party.id, v_actor, 'product_order', 'system',
         case when p_accept then 'A equipe reembolsou o pedido (teste)' else 'A equipe manteve a recusa' end,
         coalesce('Motivo: ' || v_reason, 'Nenhum valor real foi movimentado.'), party.url, 'Ver pedido'
    from (values (v_order.buyer_id, 'produtos.html?ver=pedidos'), (v_order.seller_id, 'produtos.html?ver=pedidos&aba=vendas')) party(id, url);
end $$;

-- Conversa oficial com cada lado: um chamado de suporte por pedido e por parte.
alter table public.support_tickets
  add column product_order_id uuid references public.product_orders(id) on delete set null,
  add column product_order_party text check (product_order_party in ('buyer', 'seller')),
  add constraint support_tickets_product_order_party_unique unique (product_order_id, product_order_party);

create function public.open_product_support_ticket(p_order_id uuid, p_party text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_order public.product_orders; v_ticket uuid;
begin
  if not exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'admin' and u.status = 'active') then
    raise exception using errcode = '42501', message = 'DOKE_SUPPORT_NOT_ALLOWED';
  end if;
  select * into v_order from public.product_orders where id = p_order_id for key share;
  if not found or v_order.team_requested_at is null or auth.uid() in (v_order.buyer_id, v_order.seller_id)
     or p_party is null or p_party not in ('buyer', 'seller') then
    raise exception using errcode = '42501', message = 'DOKE_SUPPORT_NOT_ALLOWED';
  end if;
  insert into public.support_tickets (user_id, category, subject, status, product_order_id, product_order_party)
  values (case when p_party = 'buyer' then v_order.buyer_id else v_order.seller_id end, 'orders',
          'Atendimento sobre um pedido de produto', 'answered', v_order.id, p_party)
  on conflict (product_order_id, product_order_party) do nothing
  returning id into v_ticket;
  if v_ticket is null then
    select t.id into v_ticket from public.support_tickets t where t.product_order_id = p_order_id and t.product_order_party = p_party;
    update public.support_tickets set status = 'answered', updated_at = now() where id = v_ticket and status = 'closed';
  end if;
  return v_ticket;
end $$;

-- O atendimento aberto pela equipe sobre um pedido não conta no limite da pessoa.
create or replace function public.open_support_ticket(p_category text, p_subject text, p_message text) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  -- Serialize opens for the same account without blocking recipient foreign-key checks.
  perform 1 from public.users where id = v_user for no key update;
  if not found then raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501'; end if;
  if (select count(*) from public.support_tickets t where t.user_id = v_user and t.status <> 'closed' and t.dispute_party is null and t.product_order_id is null) >= 5 then
    raise exception 'DOKE_SUPPORT_TOO_MANY' using errcode = '54000';
  end if;

  insert into public.support_tickets (user_id, category, subject)
  values (v_user, p_category, btrim(coalesce(p_subject, ''))) returning id into v_id;
  insert into public.support_ticket_messages (ticket_id, author_id, body)
  values (v_id, v_user, btrim(coalesce(p_message, '')));

  insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
  select u.id, 'support_ticket_opened', 'system', 'Novo chamado de suporte',
         'Há um novo chamado aguardando atendimento.', 'ajuda.html?chamado=' || v_id, 'Ver chamado'
    from public.users u
   where u.id <> v_user and private.is_site_staff(u.id);

  return v_id;
end $$;

revoke all on function public.request_product_refund_help(uuid), public.list_product_refund_cases(),
  public.decide_product_refund_case(uuid, boolean, text), public.open_product_support_ticket(uuid, text) from public, anon;
grant execute on function public.request_product_refund_help(uuid), public.list_product_refund_cases(),
  public.decide_product_refund_case(uuid, boolean, text), public.open_product_support_ticket(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
