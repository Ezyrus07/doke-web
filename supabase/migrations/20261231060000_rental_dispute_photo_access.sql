-- A equipe lê fotos apenas enquanto o caso está na fila de análise.
-- Reversão: restaurar private.can_see_rental_photo(text) de 20261230190000.
begin;

create or replace function private.can_see_rental_photo(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.rental_requests r
    where p_name = any (private.rental_photo_paths(r))
      and (
        (select auth.uid()) in (r.owner_id, r.renter_id)
        or (
          r.team_requested_at is not null and r.team_decided_at is null and r.deposit_returned_at is null
          and exists (select 1 from public.users u
            where u.id = (select auth.uid()) and u.role = 'admin' and u.status = 'active')
        )
      )
  );
$$;

commit;
