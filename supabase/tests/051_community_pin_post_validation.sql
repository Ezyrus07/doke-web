-- Fixar publicação: só dono ou moderador; uma por comunidade; a fixada vem primeiro.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mem_u uuid; pub uuid; p1 uuid; p2 uuid; first_id uuid;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  if mem_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Fixadas', null, 'public', 'dicas', null, null);
  -- A data antiga só o banco define (o INSERT do navegador não aceita created_at).
  reset role;
  insert into public.community_posts(community_id, author_id, body, created_at) values (pub, owner_u, 'antiga', now() - interval '2 days') returning id into p1;
  set local role authenticated;
  insert into public.community_posts(community_id, author_id, body) values (pub, owner_u, 'nova') returning id into p2;
  select id into first_id from public.list_community_posts(pub) limit 1;
  if first_id <> p2 then raise exception 'ordem padrao errada'; end if;

  perform public.pin_community_post(p1, true);
  select id into first_id from public.list_community_posts(pub) limit 1;
  if first_id <> p1 then raise exception 'fixada nao veio primeiro'; end if;
  perform public.pin_community_post(p2, true);
  if (select count(*) from public.list_community_posts(pub) where pinned) <> 1 then raise exception 'mais de uma fixada'; end if;
  select id into first_id from public.list_community_posts(pub) limit 1;
  if first_id <> p2 then raise exception 'nova fixada nao desafixou a antiga'; end if;
  if exists (select 1 from public.list_community_posts(pub, 30, now() + interval '1 day') where pinned) then
    raise exception 'fixada repetiu nas paginas seguintes'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  insert into public.community_members(community_id, user_id, role) values (pub, mem_u, 'member');
  begin perform public.pin_community_post(p1, true); raise exception 'membro fixou';
  exception when sqlstate '42501' then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.pin_community_post(p2, false);
  if exists (select 1 from public.list_community_posts(pub) where pinned) then raise exception 'desafixar nao desafixou'; end if;
end $t$;
rollback;
