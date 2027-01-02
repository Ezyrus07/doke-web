-- Respostas em comentários: um nível, só na mesma publicação, só membro; avisos sem duplicar; apagar leva as respostas.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mem_u uuid; other_u uuid; pub uuid; p1 uuid; p2 uuid; c1 uuid; r1 uuid; r2 uuid; n int; v uuid; blocked boolean;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into other_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mem_u) order by u.id limit 1;
  if other_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;
  delete from public.notifications where user_id in (owner_u, mem_u, other_u) and type like 'community\_%';

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Respostas', null, 'public', 'dicas', null, null);
  insert into public.community_posts(community_id, author_id, body) values (pub, owner_u, 'um') returning id into p1;
  insert into public.community_posts(community_id, author_id, body) values (pub, owner_u, 'dois') returning id into p2;
  reset role;
  insert into public.community_members(community_id, user_id, role) values (pub, mem_u, 'member'), (pub, other_u, 'member');

  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  set local role authenticated;
  c1 := public.add_community_comment(p1, 'comentario');
  perform set_config('request.jwt.claims', json_build_object('sub', other_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', other_u::text, true);
  r1 := public.add_community_comment(p1, 'resposta', c1);
  r2 := public.add_community_comment(p1, 'resposta da resposta', r1);
  select l.parent_id into v from public.list_community_comments(p1) l where l.id = r2;
  if v is distinct from c1 then raise exception 'resposta da resposta nao subiu para o principal'; end if;
  blocked := false;
  begin perform public.add_community_comment(p2, 'cruzada', c1); exception when others then blocked := true; end;
  if not blocked then raise exception 'respondeu comentario de outra publicacao'; end if;
  reset role;
  select count(*) into n from public.notifications where user_id = mem_u and type = 'community_reply';
  if n <> 1 then raise exception 'aviso de resposta errado (%)', n; end if;

  -- o dono é o autor da publicação e do comentário respondido: só o aviso de resposta
  delete from public.notifications where user_id = owner_u and type like 'community\_%';
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  c1 := public.add_community_comment(p2, 'do dono');
  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  r1 := public.add_community_comment(p2, 'ao dono', c1);
  reset role;
  select count(*) into n from public.notifications where user_id = owner_u and type in ('community_reply', 'community_comment');
  if n <> 1 or not exists (select 1 from public.notifications where user_id = owner_u and type = 'community_reply') then
    raise exception 'o dono recebeu aviso errado (%)', n; end if;

  -- apagar o comentário leva as respostas
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.delete_community_comment(c1);
  reset role;
  select count(*) into n from public.community_post_comments where id in (c1, r1);
  if n <> 0 then raise exception 'sobrou resposta orfa'; end if;

  -- quem não é membro e o visitante não respondem
  delete from public.community_members where community_id = pub and user_id = other_u;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', other_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', other_u::text, true);
  blocked := false;
  begin perform public.add_community_comment(p1, 'de fora'); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'quem saiu comentou'; end if;
  reset role;
  if has_function_privilege('anon', 'public.add_community_comment(uuid,text,uuid)', 'execute') then raise exception 'visitante pode comentar'; end if;
end $t$;
rollback;
