-- Comunidade: comentar e curtir só quem é membro; privada não vaza; apagar só autor ou gestor.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mem_u uuid; out_u uuid; pub uuid; priv uuid; p1 uuid; p2 uuid; c1 uuid; liked boolean; n int;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into out_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mem_u) order by u.id limit 1;
  if out_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Comentarios abertos', null, 'public', 'dicas', null, null);
  priv := public.create_community('Comentarios privados', null, 'private', 'dicas', null, null);
  insert into public.community_posts(community_id, author_id, body) values (pub, owner_u, 'aberta') returning id into p1;
  insert into public.community_posts(community_id, author_id, body) values (priv, owner_u, 'privada') returning id into p2;

  -- quem não é membro: não curte nem comenta, mas lê a pública; a privada não aparece
  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  begin perform public.toggle_community_post_like(p1); raise exception 'estranho curtiu';
  exception when sqlstate '42501' then null; end;
  begin perform public.add_community_comment(p1, 'oi'); raise exception 'estranho comentou';
  exception when sqlstate '42501' then null; end;
  select count(*) into n from public.list_community_comments(p2);
  if n <> 0 then raise exception 'comentarios da privada vazaram'; end if;
  begin select count(*) into n from public.community_post_comments; raise exception 'tabela de comentarios legivel'; 
  exception when insufficient_privilege then null; end;

  -- membro: curte, descurte, comenta, valida tamanho
  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  insert into public.community_members(community_id, user_id, role) values (pub, mem_u, 'member');
  liked := public.toggle_community_post_like(p1);
  if not liked then raise exception 'curtir nao curtiu'; end if;
  if not exists (select 1 from public.list_community_posts(pub) where id = p1 and like_count = 1 and liked_by_me) then
    raise exception 'contagem de curtidas errada'; end if;
  liked := public.toggle_community_post_like(p1);
  if liked then raise exception 'descurtir nao descurtiu'; end if;
  begin perform public.add_community_comment(p1, '   '); raise exception 'comentario vazio aceito';
  exception when sqlstate '22023' then null; end;
  begin perform public.add_community_comment(p1, repeat('a', 501)); raise exception 'comentario longo aceito';
  exception when sqlstate '22023' then null; end;
  c1 := public.add_community_comment(p1, ' Boa dica ');
  if not exists (select 1 from public.list_community_comments(p1) where id = c1 and body = 'Boa dica') then raise exception 'comentario nao gravou'; end if;
  if not exists (select 1 from public.list_community_posts(pub) where id = p1 and comment_count = 1) then raise exception 'contagem de comentarios errada'; end if;

  -- apagar: estranho não, autor sim; gestor apaga o de outro
  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  begin perform public.delete_community_comment(c1); raise exception 'estranho apagou comentario';
  exception when sqlstate '42501' then null; end;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.delete_community_comment(c1);
  select count(*) into n from public.list_community_comments(p1);
  if n <> 0 then raise exception 'gestor nao apagou'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  c1 := public.add_community_comment(p1, 'segundo');
  perform public.delete_community_comment(c1);

  -- visitante lê comentários da pública
  set local role anon;
  select count(*) into n from public.list_community_comments(p1);
  if n <> 0 then raise exception 'visitante ve comentario apagado'; end if;
end $t$;
rollback;
