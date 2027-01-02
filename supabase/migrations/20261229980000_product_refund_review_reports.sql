-- Kontrat — Produtos: reembolso do pedido pago (de teste) e denúncia de avaliação.
-- Quem comprou pede o reembolso uma vez: antes de confirmar o recebimento ou até 7 dias depois.
-- Quem vende aceita ou recusa com motivo, e também pode reembolsar sem pedido. Nenhum dinheiro real.
-- Denúncia de avaliação: a equipe do site decide; ocultar tira a avaliação e as fotos da página.
-- Reversão: drop function public.request_product_refund(uuid, text), public.answer_product_refund(uuid, boolean, text),
--           public.report_product_review(uuid, text), public.list_product_review_reports(), public.resolve_product_review_report(uuid, boolean);
--           drop table public.product_review_reports; recriar product_reviews_read (20261229970000);
--           alter table public.product_reviews drop column removed_at;
--           voltar o check de status e remover as colunas de reembolso (antes, resolver os pedidos reembolsados).
begin;

alter table public.product_orders drop constraint product_orders_status_check;
alter table public.product_orders
  add constraint product_orders_status_check check (status in ('awaiting_shipping', 'awaiting_payment', 'paid', 'refunded', 'cancelled')),
  add column refund_requested_at timestamptz,
  add column refund_reason text check (char_length(refund_reason) between 3 and 500),
  add column refund_declined_at timestamptz,
  add column refund_declined_reason text check (char_length(refund_declined_reason) between 3 and 500),
  add column refunded_at timestamptz;

create function public.request_product_refund(p_order_id uuid, p_reason text)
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
  update public.product_orders set refund_requested_at = now(), refund_reason = v_reason, updated_at = now() where id = v_order.id;
  select '@' || username into v_name from public.user_profiles where user_id = v_actor and username <> '';
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_order.seller_id, v_actor, 'product_order', 'system', 'Pedido de reembolso',
          coalesce(v_name, 'Um cliente') || ' pediu o reembolso de um pedido.',
          'produtos.html?ver=pedidos&aba=vendas', 'Responder');
end $$;

create function public.answer_product_refund(p_order_id uuid, p_accept boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_order public.product_orders;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_item record;
begin
  select * into v_order from public.product_orders
   where id = p_order_id and seller_id = v_actor
     and exists (select 1 from public.users where id = v_actor and status = 'active')
   for update;
  if not found then raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE'; end if;
  -- Um segundo toque não devolve o estoque duas vezes.
  if v_order.status = 'refunded' and p_accept then return; end if;
  if v_order.status <> 'paid' or p_accept is null then
    raise exception using errcode = 'P0001', message = 'DOKE_REFUND_NOT_AVAILABLE';
  end if;

  if p_accept then
    -- O estoque só volta se o produto não chegou a quem comprou.
    if v_order.received_at is null then
      for v_item in select variant_id, sum(quantity)::integer as quantity from public.product_order_items
                     where order_id = v_order.id group by variant_id order by variant_id loop
        update public.product_variants set stock = stock + v_item.quantity where id = v_item.variant_id;
      end loop;
    end if;
    update public.product_orders set status = 'refunded', refunded_at = now(), updated_at = now() where id = v_order.id;
  else
    if v_order.refund_requested_at is null or v_order.refund_declined_at is not null then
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

alter table public.product_reviews add column removed_at timestamptz;
drop policy product_reviews_read on public.product_reviews;
create policy product_reviews_read on public.product_reviews for select to anon, authenticated
  using (reviewer_id = (select auth.uid())
    or (removed_at is null and exists (select 1 from public.products p where p.id = product_id)));

create table public.product_review_reports (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.product_reviews(id) on delete cascade,
  reporter_id uuid not null references public.users(id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 500),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (review_id, reporter_id)
);
create index product_review_reports_reporter_idx on public.product_review_reports (reporter_id);
alter table public.product_review_reports enable row level security;
revoke all on public.product_review_reports from anon, authenticated;

create function public.report_product_review(p_review_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not exists (select 1 from public.users where id = v_actor and status = 'active')
     or not exists (select 1 from public.product_reviews r join public.products p on p.id = r.product_id
          where r.id = p_review_id and r.removed_at is null and r.reviewer_id <> v_actor
            and (p.review_status = 'approved' or p.seller_id = v_actor)) then
    raise exception using errcode = '42501', message = 'DOKE_REVIEW_NOT_AVAILABLE';
  end if;
  if char_length(v_reason) not between 3 and 500 then raise exception using errcode = '22023', message = 'DOKE_REASON_REQUIRED'; end if;
  insert into public.product_review_reports (review_id, reporter_id, reason) values (p_review_id, v_actor, v_reason)
  on conflict (review_id, reporter_id) do nothing;
end $$;

create function public.list_product_review_reports()
returns table (report_id uuid, product_name text, author_username text, rating integer, body text, reason text, photo_paths text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_site_staff(auth.uid()) then raise exception using errcode = '42501', message = 'DOKE_REVIEW_NOT_ALLOWED'; end if;
  return query
    select t.id, p.name::text, u.username::text, r.rating, r.comment, t.reason,
           array(select r.reviewer_id::text || '/' || photo::text from unnest(r.photos) photo)
      from public.product_review_reports t
      join public.product_reviews r on r.id = t.review_id
      join public.products p on p.id = r.product_id
      left join public.user_profiles u on u.user_id = r.reviewer_id
     where t.resolved_at is null and r.removed_at is null
     order by t.created_at
     limit 50;
end $$;

-- Ocultar conclui todas as denúncias da avaliação; ignorar só encerra a escolhida.
create function public.resolve_product_review_report(p_report_id uuid, p_hide boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_review uuid;
begin
  if not private.is_site_staff(auth.uid()) then raise exception using errcode = '42501', message = 'DOKE_REVIEW_NOT_ALLOWED'; end if;
  select review_id into v_review from public.product_review_reports where id = p_report_id and resolved_at is null;
  if v_review is null then raise exception using errcode = '22023', message = 'DOKE_REVIEW_NOT_AVAILABLE'; end if;
  if coalesce(p_hide, false) then
    update public.product_reviews set removed_at = now() where id = v_review;
    update public.product_review_reports set resolved_at = now() where review_id = v_review and resolved_at is null;
  else
    update public.product_review_reports set resolved_at = now() where id = p_report_id;
  end if;
end $$;

revoke all on function public.request_product_refund(uuid, text), public.answer_product_refund(uuid, boolean, text),
  public.report_product_review(uuid, text), public.list_product_review_reports(), public.resolve_product_review_report(uuid, boolean) from public, anon;
grant execute on function public.request_product_refund(uuid, text), public.answer_product_refund(uuid, boolean, text),
  public.report_product_review(uuid, text), public.list_product_review_reports(), public.resolve_product_review_report(uuid, boolean) to authenticated;

commit;
