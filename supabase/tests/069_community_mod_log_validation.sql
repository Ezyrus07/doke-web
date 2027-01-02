-- Registro de moderação: cada ação sobre outra pessoa entra uma vez; o próprio autor e as cascatas não entram.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mem_u uuid; other_u uuid; pub uuid; p1 uuid; p2 uuid; p3 uuid; c1 uuid; v_role uuid; n int; got text; blocked boolean;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into other_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mem_u) order by u.id limit 1;
  if other_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Registro', null, 'public', 'dicas', null, null);
  reset role;
  insert into public.community_members(community_id, user_id, role) values (pub, mem_u, 'member'), (pub, other_u, 'member');
  insert into public.community_posts(community_id, author_id, body) values (pub, mem_u, 'apagar esta') returning id into p1;
  insert into public.community_posts(community_id, author_id, body) values (pub, owner_u, 'minha') returning id into p2;
  insert into public.community_posts(community_id, author_id, body) values (pub, mem_u, 'com comentarios') returning id into p3;
  insert into public.community_post_comments(post_id, author_id, body) values (p1, other_u, 'some em cascata');
  insert into public.community_post_comments(post_id, author_id, body) values (p3, other_u, 'comentario ruim') returning id into c1;

  set local role authenticated;
  delete from public.community_posts where id = p2;
  delete from public.community_posts where id = p1;
  perform public.delete_community_comment(c1);
  perform public.set_community_member_role(pub, mem_u, 'moderator');
  perform public.set_community_member_role(pub, mem_u, 'member');
  v_role := public.create_community_role(pub, 'Ajudante', array['manage_rules']);
  perform public.assign_community_role(pub, mem_u, v_role);
  perform public.delete_community_role(v_role);
  perform public.remove_community_member(pub, other_u, true);
  perform public.unban_community_member(pub, other_u);
  perform public.remove_community_member(pub, mem_u, false);

  select string_agg(l.action, ',' order by l.id) into got from public.list_community_mod_log(pub) l;
  if got <> 'post_deleted,comment_deleted,moderator_added,moderator_removed,cargo_assigned,member_banned,member_unbanned,member_removed'
    then raise exception 'registro errado: %', got; end if;
  select count(*) into n from public.list_community_mod_log(pub) l where l.action = 'post_deleted' and l.detail = 'apagar esta';
  if n <> 1 then raise exception 'sem o trecho da publicacao'; end if;

  blocked := false;
  begin delete from public.community_mod_log where community_id = pub; exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'cliente apaga o registro'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', other_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', other_u::text, true);
  select count(*) into n from public.list_community_mod_log(pub) l;
  if n <> 0 then raise exception 'quem nao modera viu o registro'; end if;
  reset role;

  -- excluir a comunidade continua funcionando
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  delete from public.communities where id = pub;
  select count(*) into n from public.community_mod_log where community_id = pub;
  if n <> 0 then raise exception 'sobrou registro'; end if;
end $t$;
rollback;
