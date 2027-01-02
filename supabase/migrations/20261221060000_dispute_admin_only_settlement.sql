begin;

alter function public.resolve_wallet_dispute_internal(uuid, text, text, text) set schema private;
alter function private.resolve_wallet_dispute_internal(uuid, text, text, text) rename to project_and_settle_wallet_dispute;
revoke all on function private.project_and_settle_wallet_dispute(uuid, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function private.settle_wallet_dispute(uuid, text, text, text)
  from public, anon, authenticated, service_role;

create function public.resolve_wallet_dispute_internal(
  p_actor_id uuid,
  p_dispute_external_id text,
  p_resolution text,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  -- Hold the actor's row through settlement so a concurrent role change cannot race the decision.
  perform 1 from public.users
    where id = p_actor_id and role = 'admin' and status = 'active'
    for share;
  if not found then
    raise exception using errcode = '42501', message = 'DOKE_FINANCIAL_ROLE_REQUIRED';
  end if;

  return private.project_and_settle_wallet_dispute(p_actor_id, p_dispute_external_id, p_resolution, p_reason);
end;
$$;

revoke all on function public.resolve_wallet_dispute_internal(uuid, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.resolve_wallet_dispute_internal(uuid, text, text, text) to service_role;

commit;
