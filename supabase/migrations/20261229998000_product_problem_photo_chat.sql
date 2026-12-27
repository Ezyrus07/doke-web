-- Foto junto do problema e conversa entre quem comprou e quem vende, antes de reembolsar ou recusar.
-- A equipe vê a foto e a conversa só depois do pedido de ajuda.
-- Reversão: drop table public.product_order_messages; drop das funções de conversa e de private.can_see_problem_photo; bucket e políticas product-problem-media;
--           recriar request_product_refund (20261229990000) e list_product_refund_cases (20261229995000); drop column problem_photo.
begin;

alter table public.product_orders add column problem_photo uuid;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-problem-media', 'product-problem-media', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

-- Sem política de troca: a prova enviada não pode ser substituída nem apagada.
-- O admin não lê product_orders direto: quem responde se a foto pode ser vista é uma função.
create function private.can_see_problem_photo(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.product_orders o
    where p_name = o.buyer_id::text || '/' || o.problem_photo::text
      and (o.seller_id = (select auth.uid())
        or (o.team_requested_at is not null and exists (select 1 from public.users u
              where u.id = (select auth.uid()) and u.role = 'admin' and u.status = 'active'))));
$$;
revoke all on function private.can_see_problem_photo(text) from public, anon;
grant execute on function private.can_see_problem_photo(text) to authenticated;

create policy product_problem_files_read on storage.objects for select to authenticated using (
  bucket_id = 'product-problem-media'
  and ((storage.foldername(name))[1] = (select auth.uid())::text or private.can_see_problem_photo(name))
);
create policy product_problem_files_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'product-problem-media'
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (select 1 from public.product_orders o where o.buyer_id = (select auth.uid()) and o.status = 'paid')
);
create policy product_problem_files_remove on storage.objects for delete to authenticated using (
  bucket_id = 'product-problem-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and not exists (select 1 from public.product_orders o
    where storage.objects.name = o.buyer_id::text || '/' || o.problem_photo::text)
);

create or replace function private.is_closed_account_file(p_bucket text, p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_bucket in ('profile-media', 'service-media', 'professional-portfolio',
      'professional-certificates', 'professional-verification-media', 'product-review-media', 'product-problem-media')
    and (
      split_part(p_name, '/', 1) = (select auth.uid())::text
      or (split_part(p_name, '/', 1) in ('pending', 'locked') and split_part(p_name, '/', 2) = (select auth.uid())::text)
    )
    and exists (select 1 from public.users u where u.id = (select auth.uid()) and u.status = 'deleted');
$$;

drop function public.request_product_refund(uuid, text);
create function public.request_product_refund(p_order_id uuid, p_reason text, p_photo uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order public.product_orders; v_reason text := btrim(coalesce(p_reason, '')); v_name text;
begin
  select * into v_order from public.product_orders
   where id = p_order_id and buyer_id = v_actor
     and exists (select 1 from public.users where id = v_actor and status = 'active')
   for update;
  if not found then raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE'; end if;
  if char_length(v_reason) not between 3 and 500 then raise exception using errcode = '22023', message = 'DOKE_REASON_REQUIRED'; end if;
  if v_order.status <> 'paid' or v_order.refund_requested_at is not null
     or v_order.received_at < now() - interval '7 days' then
    raise exception using errcode = 'P0001', message = 'DOKE_REFUND_NOT_AVAILABLE';
  end if;
  -- A foto precisa já estar na pasta de quem comprou.
  if p_photo is not null and not exists (select 1 from storage.objects o
       where o.bucket_id = 'product-problem-media' and o.name = v_actor::text || '/' || p_photo::text) then
    raise exception using errcode = '22023', message = 'DOKE_PROBLEM_PHOTO_MISSING';
  end if;
  update public.product_orders set problem_photo = p_photo, refund_requested_at = now(), refund_reason = v_reason, updated_at = now() where id = v_order.id;
  select '@' || username into v_name from public.user_profiles where user_id = v_actor and username <> '';
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_order.seller_id, v_actor, 'product_order', 'system', 'Problema no pedido',
          coalesce(v_name, 'Um cliente') || ' informou um problema em um pedido.',
          'produtos.html?ver=pedidos&aba=vendas', 'Responder');
end $$;

drop function public.list_product_refund_cases();
create function public.list_product_refund_cases()
returns table (order_id uuid, buyer_username text, seller_username text, items text, total_cents integer,
  reason text, declined_reason text, received boolean, requested_at timestamptz, photo_path text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'admin' and u.status = 'active') then
    raise exception using errcode = '42501', message = 'DOKE_REFUND_NOT_ALLOWED';
  end if;
  return query
    select o.id, b.username::text, s.username::text,
           (select string_agg(i.quantity || ' × ' || i.name, ', ' order by i.line) from public.product_order_items i where i.order_id = o.id),
           o.items_cents + coalesce(o.shipping_cents, 0), o.refund_reason, o.refund_declined_reason,
           o.received_at is not null, o.team_requested_at, o.buyer_id::text || '/' || o.problem_photo::text
      from public.product_orders o
      left join public.user_profiles b on b.user_id = o.buyer_id
      left join public.user_profiles s on s.user_id = o.seller_id
     where o.status = 'paid' and o.team_requested_at is not null and o.team_decided_at is null
       and auth.uid() not in (o.buyer_id, o.seller_id)
     order by o.team_requested_at
     limit 50;
end $$;

create table public.product_order_messages (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.product_orders(id) on delete cascade,
  author_id uuid references public.users(id) on delete set null,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default clock_timestamp()
);
create index product_order_messages_order_idx on public.product_order_messages (order_id, created_at);
create index product_order_messages_author_idx on public.product_order_messages (author_id);
alter table public.product_order_messages enable row level security;
revoke all on public.product_order_messages from public, anon, authenticated;

create function public.send_product_order_message(p_order_id uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order public.product_orders; v_body text := btrim(coalesce(p_body, '')); v_buyer boolean;
begin
  select * into v_order from public.product_orders
   where id = p_order_id and v_actor in (buyer_id, seller_id)
     and exists (select 1 from public.users where id = v_actor and status = 'active')
   for update;
  if not found then raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE'; end if;
  if v_order.status <> 'paid' or v_order.refund_requested_at is null
     or (select count(*) from public.product_order_messages m where m.order_id = v_order.id) >= 100 then
    raise exception using errcode = 'P0001', message = 'DOKE_CHAT_NOT_AVAILABLE';
  end if;
  if char_length(v_body) not between 1 and 1000 then raise exception using errcode = '22023', message = 'DOKE_MESSAGE_REQUIRED'; end if;
  insert into public.product_order_messages (order_id, author_id, body) values (v_order.id, v_actor, v_body);
  v_buyer := v_actor = v_order.buyer_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (case when v_buyer then v_order.seller_id else v_order.buyer_id end, v_actor, 'product_order', 'system',
          'Mensagem sobre um pedido', left(v_body, 120),
          'produtos.html?ver=pedidos' || case when v_buyer then '&aba=vendas' else '' end, 'Responder');
end $$;

create function public.list_product_order_messages(p_order_id uuid)
returns table (body text, mine boolean, author_username text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.product_orders o join public.users u on u.id = auth.uid() and u.status = 'active'
       where o.id = p_order_id and (auth.uid() in (o.buyer_id, o.seller_id)
         or (u.role = 'admin' and o.team_requested_at is not null))) then
    raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE';
  end if;
  return query
    select m.body, coalesce(m.author_id = auth.uid(), false), p.username::text, m.created_at
      from public.product_order_messages m
      left join public.user_profiles p on p.user_id = m.author_id
     where m.order_id = p_order_id
     order by m.created_at
     limit 100;
end $$;

revoke all on function public.request_product_refund(uuid, text, uuid), public.list_product_refund_cases(),
  public.send_product_order_message(uuid, text), public.list_product_order_messages(uuid) from public, anon;
grant execute on function public.request_product_refund(uuid, text, uuid), public.list_product_refund_cases(),
  public.send_product_order_message(uuid, text), public.list_product_order_messages(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
