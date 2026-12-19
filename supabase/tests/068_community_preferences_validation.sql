-- Fixar e silenciar: só a própria preferência, só membro; silenciado não recebe conversa, mas recebe moderação.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mem_u uuid; out_u uuid; a uuid; b uuid; p1 uuid; n int; got uuid[]; blocked boolean;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into out_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mem_u) order by u.id limit 1;
  if out_u is null then raise exception 'faltam contas para o teste'; end if;
  update public.user_profiles set username = 'pref.dono' where user_id = owner_u;
  delete from public.communities where owner_id in (owner_u, mem_u);
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  a := public.create_community('Pref A', null, 'public', 'dicas', null, null);
  b := public.create_community('Pref B', null, 'public', 'dicas', null, null);
  reset role;
  update public.communities set created_at = now() - interval '1 day' where id = a;
  insert into public.community_members(community_id, user_id, role) values (a, mem_u, 'member');
  insert into public.community_posts(community_id, author_id, body) values (a, mem_u, 'oi') returning id into p1;
  delete from public.notifications where user_id = mem_u and type like 'community\_%';

  set local role authenticated;
  select array_agg(l.id) into got from public.list_communities(p_scope => 'mine') l where l.id in (a, b);
  if got <> array[b, a] then raise exception 'ordem sem fixar mudou'; end if;
  perform public.set_community_preference(a, p_pinned => true);
  select array_agg(l.id) into got from public.list_communities(p_scope => 'mine') l where l.id in (a, b);
  if got <> array[a, b] then raise exception 'fixada nao subiu'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  select count(*) into n from public.list_communities(p_id => a) l where not l.is_pinned and not l.is_muted;
  if n <> 1 then raise exception 'preferencia de um apareceu para outro'; end if;
  perform public.set_community_preference(a, p_muted => true);
  select count(*) into n from public.list_communities(p_id => a) l where l.is_muted and not l.is_pinned;
  if n <> 1 then raise exception 'silenciar nao ficou'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.add_community_comment(p1, 'resposta @pref.dono');
  reset role;
  select count(*) into n from public.notifications where user_id = mem_u and type in ('community_comment', 'community_mention');
  if n <> 0 then raise exception 'silenciada ainda avisou (%)', n; end if;
  set local role authenticated;
  perform public.set_community_member_role(a, mem_u, 'moderator');
  reset role;
  select count(*) into n from public.notifications where user_id = mem_u and type = 'community_moderator';
  if n <> 1 then raise exception 'aviso de cargo foi calado (%)', n; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  set local role authenticated;
  blocked := false;
  begin perform public.set_community_preference(a, p_muted => true); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'quem nao e membro mudou preferencia'; end if;
  if has_function_privilege('anon', 'public.set_community_preference(uuid,boolean,boolean)', 'execute') then raise exception 'visitante pode chamar'; end if;
  reset role;
end $t$;
rollback;
