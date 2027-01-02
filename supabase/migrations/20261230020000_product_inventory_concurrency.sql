begin;

-- Initial stock still uses the owner-only INSERT policy. Existing inventory
-- must go through compare-and-set; payments and refunds keep their internal
-- definer privileges and atomic debits/credits.
revoke update (stock) on public.product_variants from authenticated;

create function public.set_product_variant_stock(
  p_variant_id uuid, p_expected_stock integer, p_stock integer
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_product_id uuid;
  v_stock integer;
begin
  -- Preserve the owner, active seller and non-removed checks from variant RLS.
  -- Lock the variant before the product, matching inventory consumers.
  select v.product_id, v.stock into v_product_id, v_stock
  from public.product_variants v
  where v.id = p_variant_id and private.can_edit_product(v.product_id)
  for no key update;
  if not found then
    raise exception using errcode = '42501', message = 'DOKE_PRODUCT_NOT_ALLOWED';
  end if;

  perform 1 from public.products where id = v_product_id for no key update;
  if not found or not private.can_edit_product(v_product_id) then
    raise exception using errcode = '42501', message = 'DOKE_PRODUCT_NOT_ALLOWED';
  end if;
  if p_stock is null or p_stock not between 0 and 100000 then
    raise exception using errcode = '22023', message = 'DOKE_STOCK_INVALID';
  end if;
  if p_expected_stock is distinct from v_stock then
    raise exception using errcode = 'P0001', message = 'DOKE_STOCK_CHANGED';
  end if;

  update public.product_variants set stock = p_stock where id = p_variant_id;
end;
$$;

revoke all on function public.set_product_variant_stock(uuid, integer, integer) from public, anon;
grant execute on function public.set_product_variant_stock(uuid, integer, integer) to authenticated;

commit;
