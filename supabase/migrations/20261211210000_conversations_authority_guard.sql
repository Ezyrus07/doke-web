-- CONVERSATIONS-AUTHORITY forward-only migration.
-- Effect for authenticated callers (service_role and owner roles are unaffected):
--  * INSERT: the caller must be the client or the professional, the conversation
--    must reference an existing order, and client/professional must match that
--    order exactly. Status must be 'active'.
--  * UPDATE: only status, last_message_at, order_id and updated_at can change.
--    id, client_id, professional_id, external_id, metadata and created_at are
--    immutable. order_id may only point to an order with the same two
--    participants. A 'blocked' conversation cannot be reopened by authenticated
--    callers.
--
-- Not applied to any hosted project. Needs explicit staging approval.
--
-- Rollback:
--   begin;
--   drop trigger if exists trg_conversations_authenticated_insert_authority on public.conversations;
--   drop trigger if exists trg_conversations_authenticated_update_authority on public.conversations;
--   drop function if exists private.enforce_authenticated_conversation_insert();
--   drop function if exists private.enforce_authenticated_conversation_update();
--   revoke update on table public.conversations from authenticated;
--   grant update on table public.conversations to authenticated;
--   commit;
begin;

revoke update on table public.conversations from authenticated;
revoke update (id, order_id, client_id, professional_id, status, last_message_at,
  created_at, external_id, metadata, updated_at)
  on table public.conversations from authenticated;
grant update (order_id, status, last_message_at, updated_at)
  on table public.conversations to authenticated;

create or replace function private.enforce_authenticated_conversation_insert()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog
as $function$
declare
  actor_id uuid;
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') then
    return new;
  end if;
  if current_user <> 'authenticated' then
    raise exception 'DOKE_CONVERSATION_ROLE_FORBIDDEN' using errcode = '42501';
  end if;
  actor_id := auth.uid();
  if actor_id is null or actor_id not in (new.client_id, new.professional_id) then
    raise exception 'DOKE_CONVERSATION_ACTOR_NOT_PARTICIPANT' using errcode = '42501';
  end if;
  if new.order_id is null or new.status <> 'active' then
    raise exception 'DOKE_CONVERSATION_ORDER_REQUIRED' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.orders o
    where o.id = new.order_id
      and o.client_id = new.client_id
      and o.professional_id = new.professional_id
  ) then
    raise exception 'DOKE_CONVERSATION_ORDER_MISMATCH' using errcode = '42501';
  end if;
  return new;
end;
$function$;

create or replace function private.enforce_authenticated_conversation_update()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog
as $function$
declare
  actor_id uuid;
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') then
    return new;
  end if;
  if current_user <> 'authenticated' then
    raise exception 'DOKE_CONVERSATION_ROLE_FORBIDDEN' using errcode = '42501';
  end if;
  actor_id := auth.uid();
  if actor_id is null or actor_id not in (old.client_id, old.professional_id) then
    raise exception 'DOKE_CONVERSATION_ACTOR_NOT_PARTICIPANT' using errcode = '42501';
  end if;
  if (to_jsonb(new) - 'status' - 'last_message_at' - 'order_id' - 'updated_at')
       is distinct from
     (to_jsonb(old) - 'status' - 'last_message_at' - 'order_id' - 'updated_at') then
    raise exception 'DOKE_CONVERSATION_IDENTITY_IMMUTABLE' using errcode = '42501';
  end if;
  if new.order_id is distinct from old.order_id then
    if new.order_id is null or not exists (
      select 1 from public.orders o
      where o.id = new.order_id
        and o.client_id = old.client_id
        and o.professional_id = old.professional_id
    ) then
      raise exception 'DOKE_CONVERSATION_ORDER_MISMATCH' using errcode = '42501';
    end if;
  end if;
  if old.status = 'blocked' and new.status <> 'blocked' then
    raise exception 'DOKE_CONVERSATION_BLOCKED' using errcode = '42501';
  end if;
  return new;
end;
$function$;

revoke all on function private.enforce_authenticated_conversation_insert()
  from public, anon, authenticated;
revoke all on function private.enforce_authenticated_conversation_update()
  from public, anon, authenticated;
grant execute on function private.enforce_authenticated_conversation_insert() to service_role;
grant execute on function private.enforce_authenticated_conversation_update() to service_role;

drop trigger if exists trg_conversations_authenticated_insert_authority on public.conversations;
create trigger trg_conversations_authenticated_insert_authority
  before insert on public.conversations
  for each row
  execute function private.enforce_authenticated_conversation_insert();

drop trigger if exists trg_conversations_authenticated_update_authority on public.conversations;
create trigger trg_conversations_authenticated_update_authority
  before update on public.conversations
  for each row
  execute function private.enforce_authenticated_conversation_update();

commit;
