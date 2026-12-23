begin;

create function private.can_mediate_dispute(p_dispute_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.payment_disputes d
    join public.users actor on actor.id = auth.uid()
    where d.id = p_dispute_id
      and actor.role in ('support', 'admin') and actor.status = 'active'
      and actor.id not in (d.client_id, d.professional_id)
  )
$$;
revoke all on function private.can_mediate_dispute(uuid) from public, anon, authenticated;

create function public.list_dispute_support_tickets(p_dispute_id uuid)
returns table (id uuid, party text, status text, updated_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.can_mediate_dispute(p_dispute_id) then
    raise exception 'DOKE_SUPPORT_NOT_ALLOWED' using errcode = '42501';
  end if;
  return query select t.id, t.dispute_party, t.status, t.updated_at
    from public.support_tickets t where t.dispute_id = p_dispute_id order by t.dispute_party;
end
$$;
revoke all on function public.list_dispute_support_tickets(uuid) from public, anon;
grant execute on function public.list_dispute_support_tickets(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
