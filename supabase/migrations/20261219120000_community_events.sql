-- Kontrat — comunidades: eventos. Quem modera publicações cria, edita e exclui; membros confirmam presença.
-- Quem vê a comunidade vê os eventos e quantos vão; a lista de quem vai não sai do banco.
-- Só aparecem os eventos que ainda não passaram (com 6 horas de folga).
-- Reversão: drop function public.list_community_events(uuid), public.save_community_event(uuid, uuid, text, timestamptz, text, text),
-- public.delete_community_event(uuid), public.attend_community_event(uuid, boolean);
-- drop table public.community_event_attendees, public.community_events.
begin;

create table public.community_events (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  created_by uuid references public.users(id) on delete set null,
  title text not null check (char_length(title) between 3 and 80),
  starts_at timestamptz not null,
  place text not null default '' check (char_length(place) <= 120),
  description text not null default '' check (char_length(description) <= 500),
  created_at timestamptz not null default now()
);
create index community_events_upcoming_idx on public.community_events (community_id, starts_at);
create table public.community_event_attendees (
  event_id uuid not null references public.community_events(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  primary key (event_id, user_id)
);
alter table public.community_events enable row level security;
alter table public.community_event_attendees enable row level security;
revoke all on table public.community_events, public.community_event_attendees from anon, authenticated;

create function public.list_community_events(p_community_id uuid)
returns table (id uuid, title text, starts_at timestamptz, place text, description text, going_count int, going_by_me boolean)
language sql stable security definer set search_path = ''
as $$
  -- Quem saiu da comunidade deixa de contar.
  select e.id, e.title, e.starts_at, e.place, e.description,
         (select count(*)::int from public.community_event_attendees a
            join public.community_members m on m.community_id = e.community_id and m.user_id = a.user_id
           where a.event_id = e.id),
         exists (select 1 from public.community_event_attendees a where a.event_id = e.id and a.user_id = auth.uid())
    from public.community_events e
    join public.communities c on c.id = e.community_id
   where e.community_id = p_community_id
     and e.starts_at > now() - interval '6 hours'
     and (c.visibility = 'public' or private.is_community_member(c.id, auth.uid()))
   order by e.starts_at, e.id
   limit 50
$$;
revoke all on function public.list_community_events(uuid) from public;
grant execute on function public.list_community_events(uuid) to anon, authenticated;

-- p_event_id nulo cria; com id, altera o evento daquela comunidade.
create function public.save_community_event(p_community_id uuid, p_event_id uuid, p_title text, p_starts_at timestamptz, p_place text, p_description text)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_title text := btrim(coalesce(p_title, '')); v_place text := btrim(coalesce(p_place, ''));
        v_description text := btrim(coalesce(p_description, '')); v_id uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not private.community_can(p_community_id, uid, 'moderate_posts') then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if char_length(v_title) not between 3 and 80 or char_length(v_place) > 120 or char_length(v_description) > 500
     or p_starts_at is null or p_starts_at <= now() or p_starts_at > now() + interval '2 years' then
    raise exception 'DOKE_COMMUNITY_INVALID_EVENT' using errcode = '22023'; end if;
  if p_event_id is null then
    -- Trava a comunidade para o limite valer mesmo com dois envios ao mesmo tempo.
    perform 1 from public.communities where id = p_community_id for update;
    if (select count(*) from public.community_events where community_id = p_community_id and starts_at > now()) >= 30 then
      raise exception 'DOKE_COMMUNITY_EVENT_LIMIT' using errcode = '54000'; end if;
    insert into public.community_events (community_id, created_by, title, starts_at, place, description)
    values (p_community_id, uid, v_title, p_starts_at, v_place, v_description) returning id into v_id;
  else
    update public.community_events set title = v_title, starts_at = p_starts_at, place = v_place, description = v_description
     where id = p_event_id and community_id = p_community_id returning id into v_id;
    if v_id is null then raise exception 'DOKE_COMMUNITY_EVENT_GONE' using errcode = 'P0001'; end if;
  end if;
  return v_id;
end $$;
revoke all on function public.save_community_event(uuid, uuid, text, timestamptz, text, text) from public, anon;
grant execute on function public.save_community_event(uuid, uuid, text, timestamptz, text, text) to authenticated;

create function public.delete_community_event(p_event_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_community uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select community_id into v_community from public.community_events where id = p_event_id;
  if v_community is null or not private.community_can(v_community, uid, 'moderate_posts') then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  delete from public.community_events where id = p_event_id;
end $$;
revoke all on function public.delete_community_event(uuid) from public, anon;
grant execute on function public.delete_community_event(uuid) to authenticated;

create function public.attend_community_event(p_event_id uuid, p_going boolean) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_community uuid;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  select community_id into v_community from public.community_events where id = p_event_id and starts_at > now() - interval '6 hours';
  if v_community is null then raise exception 'DOKE_COMMUNITY_EVENT_GONE' using errcode = 'P0001'; end if;
  if not private.is_community_member(v_community, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if coalesce(p_going, false) then
    insert into public.community_event_attendees (event_id, user_id) values (p_event_id, uid) on conflict do nothing;
  else
    delete from public.community_event_attendees where event_id = p_event_id and user_id = uid;
  end if;
end $$;
revoke all on function public.attend_community_event(uuid, boolean) from public, anon;
grant execute on function public.attend_community_event(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
