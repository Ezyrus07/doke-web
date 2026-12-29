-- A foto enviada num problema de produto é prova: quem exclui a conta não a apaga junto.
-- Mesma regra já usada para as fotos de aluguel. Permissões inalteradas.
-- Reversão: recriar private.is_closed_account_file como em 20261230190000.
begin;

create function private.problem_photo_taken(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.product_orders o where p_name = o.buyer_id::text || '/' || o.problem_photo::text);
$$;
revoke all on function private.problem_photo_taken(text) from public, anon;
grant execute on function private.problem_photo_taken(text) to authenticated;

create or replace function private.is_closed_account_file(p_bucket text, p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_bucket in ('profile-media', 'service-media', 'professional-portfolio',
      'professional-certificates', 'professional-verification-media', 'product-review-media', 'product-problem-media', 'rental-photos')
    and (
      split_part(p_name, '/', 1) = (select auth.uid())::text
      or (split_part(p_name, '/', 1) in ('pending', 'locked') and split_part(p_name, '/', 2) = (select auth.uid())::text)
    )
    and exists (select 1 from public.users u where u.id = (select auth.uid()) and u.status = 'deleted')
    -- Foto que é prova não sai junto com a conta.
    and not (p_bucket = 'rental-photos' and private.rental_photo_taken(p_name))
    and not (p_bucket = 'product-problem-media' and private.problem_photo_taken(p_name));
$$;

commit;
