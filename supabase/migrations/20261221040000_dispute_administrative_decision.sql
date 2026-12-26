begin;

-- Previously published callers may still reach this action through the sandbox dispatcher.
create or replace function private.finance_sandbox_withdraw_contest(p_actor_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  raise exception using errcode = '42501', message = 'DOKE_DISPUTE_ADMIN_DECISION_REQUIRED';
end;
$$;

commit;
