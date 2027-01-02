-- Editar publicação: só o autor, só enquanto membro e no ar; a marca "editada" é do servidor; canal só leitura barra.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mem_u uuid; other_u uuid; pub uuid; ch uuid; p1 uuid; p2 uuid; n int; t timestamptz; blocked boolean;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into other_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mem_u) order by u.id limit 1;
  if other_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Edicao', null, 'public', 'dicas', null, null);
  ch := public.create_community_channel(pub, 'Avisos', false);
  reset role;
  insert into public.community_members(community_id, user_id, role) values (pub, mem_u, 'member'), (pub, other_u, 'member');

  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  set local role authenticated;
  insert into public.community_posts(community_id, author_id, body) values (pub, mem_u, 'original') returning id into p1;
  insert into public.community_posts(community_id, author_id, body, channel_id) values (pub, mem_u, 'no canal', ch) returning id into p2;
  select l.edited_at into t from public.list_community_posts(pub) l where l.id = p1;
  if t is not null then raise exception 'publicacao nova marcada como editada'; end if;

  update public.community_posts set body = 'corrigido' where id = p1;
  select l.edited_at into t from public.list_community_posts(pub) l where l.id = p1 and l.body = 'corrigido';
  if t is null then raise exception 'autor nao conseguiu editar ou faltou a marca'; end if;

  blocked := false;
  begin update public.community_posts set edited_at = null where id = p1; exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'cliente escreveu edited_at'; end if;
  blocked := false;
  begin update public.community_posts set body = '   ' where id = p1; exception when check_violation then blocked := true; end;
  if not blocked then raise exception 'aceitou texto vazio'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', other_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', other_u::text, true);
  update public.community_posts set body = 'invadido' where id = p1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'outra pessoa editou'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  update public.community_posts set body = 'pelo dono' where id = p1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'o dono editou o texto de outra pessoa'; end if;
  perform public.update_community_channel(ch, 'Avisos', true);

  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  blocked := false;
  begin update public.community_posts set body = 'no canal fechado' where id = p2;
  exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'editou em canal so leitura'; end if;

  reset role;
  delete from public.community_members where community_id = pub and user_id = mem_u;
  set local role authenticated;
  blocked := false;
  begin
    update public.community_posts set body = 'depois de sair' where id = p1;
    get diagnostics n = row_count;
    blocked := n = 0;
  exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'quem saiu da comunidade editou'; end if;
  reset role;
end $t$;
rollback;
