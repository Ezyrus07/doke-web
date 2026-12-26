-- "Online", "digitando" e "gravando" na sala da comunidade: o canal privado só abre para membros.
-- Rollback: drop policy community_receive_room_presence on realtime.messages;
--           drop policy community_send_room_presence on realtime.messages;
--           drop function public.can_access_community_ephemeral_topic(text);
begin;

create function public.can_access_community_ephemeral_topic(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
     or coalesce(p_topic, '') !~ '^doke:community:[0-9a-fA-F-]{36}:ephemeral$' then
    return false;
  end if;
  return private.is_community_member(split_part(p_topic, ':', 3)::uuid, auth.uid());
exception
  when others then
    return false;
end;
$$;

revoke all on function public.can_access_community_ephemeral_topic(text) from public, anon;
grant execute on function public.can_access_community_ephemeral_topic(text) to authenticated;

create policy community_receive_room_presence
on realtime.messages for select to authenticated
using (extension in ('presence', 'broadcast') and public.can_access_community_ephemeral_topic(realtime.topic()));

create policy community_send_room_presence
on realtime.messages for insert to authenticated
with check (extension in ('presence', 'broadcast') and public.can_access_community_ephemeral_topic(realtime.topic()));

commit;
