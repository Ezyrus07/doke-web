begin;

create function private.limit_order_request_location()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
declare
  v_mode text := lower(btrim(coalesce(new.service_snapshot->>'serviceMode', '')));
  v_location jsonb := coalesce(new.metadata->'locationDetails', '{}'::jsonb);
  v_district text := left(btrim(coalesce(v_location->>'bairro', '')), 100);
  v_city text := left(btrim(coalesce(v_location->>'cidade', '')), 80);
  v_state text := upper(btrim(coalesce(v_location->>'uf', '')));
begin
  if new.status <> 'requested' then return new; end if;
  if v_mode = '' and coalesce(new.metadata->>'requestType', '') <> 'Solicitação de orçamento'
      and not (coalesce(new.metadata, '{}'::jsonb) ? 'locationDetails') then
    return new;
  end if;

  new.metadata := coalesce(new.metadata, '{}'::jsonb) - array[
    'location', 'locationTitle', 'locationDetails', 'address', 'endereco', 'city', 'state', 'cep'
  ];
  if v_mode in ('online', 'remoto', 'remote') then
    new.city := null;
    new.state := null;
    return new;
  end if;

  if v_district = '' or v_city = '' or v_state !~ '^[A-Z]{2}$' then
    raise exception using errcode = '22023', message = 'DOKE_ORDER_APPROXIMATE_LOCATION_REQUIRED';
  end if;

  new.city := v_city;
  new.state := v_state;
  new.metadata := new.metadata || jsonb_build_object('locationDetails',
    jsonb_build_object('bairro', v_district, 'cidade', v_city, 'uf', v_state));
  return new;
end;
$$;

-- PostgreSQL runs triggers for the same event in name order, after service snapshot authority here.
create trigger trg_orders_validate_request_location
before insert or update of status on public.orders
for each row when (new.status = 'requested')
execute function private.limit_order_request_location();

commit;
