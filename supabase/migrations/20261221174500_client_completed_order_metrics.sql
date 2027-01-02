begin;

-- A financial resolution can close a case without the client confirming service.
create or replace function private.refresh_client_profile_metrics(p_user_id uuid)
returns public.client_profiles
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_orders_count integer := 0;
  v_reviews_count integer := 0;
  v_average_rating numeric(3,2) := 0;
  v_row public.client_profiles%rowtype;
begin
  if p_user_id is null or not exists (select 1 from public.users where id = p_user_id) then
    raise exception using errcode = '22023', message = 'DOKE_CLIENT_PROFILE_USER_INVALID';
  end if;

  select count(*)::integer
    into v_orders_count
  from public.orders o
  where o.client_id = p_user_id
    and o.status = 'completed'
    and not exists (
      select 1
      from public.payment_disputes d
      where d.order_id = o.id
        and d.status = 'released'
        and d.resolved_by is not null
        and d.resolved_at is not null
    );

  select
    count(*)::integer,
    coalesce(round(avg(r.rating)::numeric, 2), 0)::numeric(3,2)
  into v_reviews_count, v_average_rating
  from public.reviews r
  join public.orders o on o.id = r.order_id
  where r.reviewed_user_id = p_user_id
    and o.client_id = p_user_id
    and o.status = 'completed'
    and r.status = 'published';

  insert into public.client_profiles (
    user_id,
    orders_count,
    average_rating,
    reviews_count,
    created_at,
    updated_at
  ) values (
    p_user_id,
    v_orders_count,
    v_average_rating,
    v_reviews_count,
    now(),
    now()
  )
  on conflict (user_id) do update
    set orders_count = excluded.orders_count,
        average_rating = excluded.average_rating,
        reviews_count = excluded.reviews_count,
        updated_at = excluded.updated_at
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function private.refresh_client_profile_metrics(uuid)
  from public, anon, authenticated, service_role;

-- Refresh only clients whose completed orders include a resolved administrative release.
do $$
declare
  v_client_id uuid;
begin
  for v_client_id in
    select distinct o.client_id
    from public.orders o
    join public.payment_disputes d on d.order_id = o.id
    where o.status = 'completed'
      and d.status = 'released'
      and d.resolved_by is not null
      and d.resolved_at is not null
  loop
    perform private.refresh_client_profile_metrics(v_client_id);
  end loop;
end;
$$;

commit;
