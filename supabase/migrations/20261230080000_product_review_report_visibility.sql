-- O catálogo e a denúncia compartilham o critério de publicação.
-- O vendedor mantém o acesso às avaliações do próprio produto mesmo fora do catálogo.
-- Reversão: restaurar products_read (20261228100000) e report_product_review
-- (20261229980000), depois remover private.product_is_in_catalog.
begin;

create function private.product_is_in_catalog(p_status text, p_paused boolean, p_seller_id uuid)
returns boolean language sql stable set search_path = '' as $$
  select p_status = 'approved' and not p_paused and public.can_sell_products(p_seller_id)
$$;

-- A RLS de produtos usa o predicado com os papéis de leitura existentes.
-- A função só consulta a elegibilidade pública, sem elevar privilégios.
revoke all on function private.product_is_in_catalog(text, boolean, uuid) from public;
grant execute on function private.product_is_in_catalog(text, boolean, uuid) to anon, authenticated;

alter policy products_read on public.products using (
  private.product_is_in_catalog(review_status, paused, seller_id)
  or seller_id = (select auth.uid())
  or public.can_review_products()
);

create or replace function public.report_product_review(p_review_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_reason text := btrim(coalesce(p_reason, ''));
begin
  -- A função roda como dona. Aplica explicitamente a regra de publicação e de autoria.
  if not exists (select 1 from public.users where id = v_actor and status = 'active')
     or not exists (select 1 from public.product_reviews r join public.products p on p.id = r.product_id
          where r.id = p_review_id and r.removed_at is null and r.reviewer_id <> v_actor
            and (private.product_is_in_catalog(p.review_status, p.paused, p.seller_id) or p.seller_id = v_actor)) then
    raise exception using errcode = '42501', message = 'DOKE_REVIEW_NOT_AVAILABLE';
  end if;
  if char_length(v_reason) not between 3 and 500 then raise exception using errcode = '22023', message = 'DOKE_REASON_REQUIRED'; end if;
  insert into public.product_review_reports (review_id, reporter_id, reason) values (p_review_id, v_actor, v_reason)
  on conflict (review_id, reporter_id) do nothing;
end $$;

revoke all on function public.report_product_review(uuid, text) from public, anon;
grant execute on function public.report_product_review(uuid, text) to authenticated;

commit;
