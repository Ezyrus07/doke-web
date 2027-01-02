-- my_community_ban: responde só sobre a própria pessoa (banida sim; outra pessoa, desbanida e visitante não),
-- e a pessoa banida continua sem conseguir entrar.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; banned_u uuid; other_u uuid; pub uuid;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into banned_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into other_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, banned_u) order by u.id limit 1;
  if other_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Banimento visivel', null, 'public', 'dicas', null, null);
  reset role;
  insert into public.community_members(community_id, user_id, role) values (pub, banned_u, 'member');
  set local role authenticated;
  perform public.remove_community_member(pub, banned_u, true);
  if public.my_community_ban(pub) then raise exception 'dono aparece como banido'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', banned_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', banned_u::text, true);
  if not public.my_community_ban(pub) then raise exception 'banido nao foi reconhecido'; end if;
  begin insert into public.community_members(community_id, user_id, role) values (pub, banned_u, 'member'); raise exception 'banido entrou';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', other_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', other_u::text, true);
  if public.my_community_ban(pub) then raise exception 'outra pessoa aparece como banida'; end if;

  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  begin perform public.my_community_ban(pub); raise exception 'visitante executou';
  exception when insufficient_privilege then null; end;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  perform public.unban_community_member(pub, banned_u);
  perform set_config('request.jwt.claims', json_build_object('sub', banned_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', banned_u::text, true);
  if public.my_community_ban(pub) then raise exception 'desbanido continua banido'; end if;
  insert into public.community_members(community_id, user_id, role) values (pub, banned_u, 'member');
end $t$;
rollback;
