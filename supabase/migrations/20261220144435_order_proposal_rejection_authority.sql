-- Proposal rejection and version approval must serialize on the same order.
begin;

create function public.reject_order_proposal_command(p_order_id uuid, p_note text)
returns public.orders
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'DOKE_ORDER_AUTH_REQUIRED';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.client_id is distinct from v_actor then
    raise exception using errcode = '42501', message = 'DOKE_ORDER_CLIENT_REQUIRED';
  end if;

  if exists (select 1 from private.order_proposal_approvals where order_id = p_order_id) then
    raise exception using errcode = 'P0001', message = 'DOKE_PROPOSAL_ALREADY_APPROVED';
  end if;
  if v_order.status <> 'quoted' then
    raise exception using errcode = 'P0001', message = 'DOKE_ORDER_CONFLICT';
  end if;

  return public.transition_order_status(p_order_id, 'quoted', 'cancelled', 'decline', p_note);
end;
$$;

revoke all on function public.reject_order_proposal_command(uuid, text) from public, anon;
grant execute on function public.reject_order_proposal_command(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
