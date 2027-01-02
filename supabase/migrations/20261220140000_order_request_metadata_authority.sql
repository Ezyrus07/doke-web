begin;

-- The request form supplies details and quote answers. Lifecycle projections
-- are written by the commands that own each transition.
create function private.filter_order_request_metadata() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if jsonb_typeof(new.metadata) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'DOKE_ORDER_METADATA_INVALID';
  end if;

  select coalesce(jsonb_object_agg(field.key, field.value), '{}'::jsonb)
    into new.metadata
  from jsonb_each(new.metadata) as field
  where lower(field.key) !~ '^(payment|escrow|charge|proposal|completion|dispute|refund|wallet|transaction|cancel|review|approval|status|amount_?cents|gross_?amount|charged_?amount|net_?amount|discount_?amount|platform_?fee|financial|released|held|completed|accepted|quoted|started|approved|rejected|paid|currency$)';

  return new;
end;
$$;

revoke all on function private.filter_order_request_metadata() from public, anon, authenticated;

create trigger trg_order_request_metadata
before insert on public.orders
for each row when (new.status = 'requested')
execute function private.filter_order_request_metadata();

commit;
