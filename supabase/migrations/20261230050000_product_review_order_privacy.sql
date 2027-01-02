-- A avaliação visível é pública, mas a ligação com o pedido é privada.
-- Para reverter este contrato, restaurar em conjunto o cliente e os grants.
begin;

-- A RLS existente segue filtrando por autoria, visibilidade e moderação.
-- O Storage ainda pode consultar autor/fotos para autorizar a leitura da mídia.
revoke select on table public.product_reviews from public, anon, authenticated;
grant select (id, product_id, reviewer_id, rating, comment, photos, created_at, removed_at)
  on table public.product_reviews to anon, authenticated;

-- O histórico precisa saber se seu próprio pedido já foi avaliado, inclusive
-- quando a avaliação foi moderada. A função só retorna vínculos do comprador
-- autenticado e nunca expõe o vínculo a quem vende ou a terceiros.
create function public.list_my_product_order_reviews(p_order_ids uuid[])
returns table (order_id uuid, product_id uuid, rating integer)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'DOKE_ORDER_AUTH_REQUIRED';
  end if;
  if p_order_ids is null then
    raise exception using errcode = '22023', message = 'DOKE_ORDER_IDS_REQUIRED';
  end if;

  return query
    select r.order_id, r.product_id, r.rating
    from public.product_reviews r
    join public.product_orders o on o.id = r.order_id
    where o.buyer_id = v_actor and r.reviewer_id = v_actor
      and r.order_id = any (p_order_ids);
end;
$$;
revoke all on function public.list_my_product_order_reviews(uuid[]) from public, anon;
grant execute on function public.list_my_product_order_reviews(uuid[]) to authenticated;

commit;
