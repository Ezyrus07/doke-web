-- Kontrat — Listas de seguidores e de quem a pessoa segue.
-- "Mostrar quem me segue e quem eu sigo" fica em users.settings.privacy.followLists (ligado se não houver).
-- O dono sempre vê as próprias listas. Para os outros, a ligação só aparece se os dois mostram.
-- As contagens (follow_counts) continuam iguais. A tabela segue sem leitura direta de terceiros.
-- Reversão: drop function public.list_follows(uuid, text); drop function private.shows_follows(uuid);
create function private.shows_follows(p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select u.settings -> 'privacy' ->> 'followLists' from public.users u where u.id = p_user), 'true') <> 'false'
$$;
revoke all on function private.shows_follows(uuid) from public, anon, authenticated;

create function public.list_follows(p_user uuid, p_kind text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_own boolean := coalesce(auth.uid() = p_user, false);
  v_people jsonb;
begin
  if p_kind not in ('followers', 'following') then
    raise exception using errcode = '22023', message = 'DOKE_FOLLOW_KIND_INVALID';
  end if;
  if not exists (select 1 from public.users u where u.id = p_user and u.status = 'active')
     or not (v_own or private.shows_follows(p_user)) then
    return jsonb_build_object('visible', false, 'people', '[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', r.person, 'username', r.username, 'display_name', r.display_name,
           'avatar_url', r.avatar_url, 'professional', private.is_followable_professional(r.person)
         ) order by r.created_at desc, r.person), '[]'::jsonb)
    into v_people
    from (
      select f.person, f.created_at, p.username, p.display_name, p.avatar_url
        from (
          select case when p_kind = 'followers' then follower_id else professional_id end as person, created_at
            from public.professional_follows
           where case when p_kind = 'followers' then professional_id else follower_id end = p_user
        ) f
        join public.users u on u.id = f.person and u.status = 'active'
        join public.user_profiles p on p.user_id = f.person
       where v_own or coalesce(f.person = auth.uid(), false) or private.shows_follows(f.person)
       order by f.created_at desc, f.person
       limit 100
    ) r;
  return jsonb_build_object('visible', true, 'people', v_people);
end $$;
revoke all on function public.list_follows(uuid, text) from public;
grant execute on function public.list_follows(uuid, text) to anon, authenticated;
