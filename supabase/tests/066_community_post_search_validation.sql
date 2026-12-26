-- Busca e ordem das publicações: acento, autor, ordem, fixada, paginação e quem vê.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mem_u uuid; out_u uuid; pub uuid; a uuid; b uuid; c uuid; n int; got uuid[];
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into out_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mem_u) order by u.id limit 1;
  if out_u is null then raise exception 'faltam contas para o teste'; end if;
  update public.user_profiles set username = 'busca.membro' where user_id = mem_u;
  delete from public.communities where owner_id = owner_u;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Busca', null, 'public', 'dicas', null, null);
  reset role;
  insert into public.community_members(community_id, user_id, role) values (pub, mem_u, 'member');
  insert into public.community_posts(community_id, author_id, body, status, created_at, pinned_at)
    values (pub, owner_u, 'Instalação ELÉTRICA 100% pronta', 'published', now() - interval '3 days', now()) returning id into a;
  insert into public.community_posts(community_id, author_id, body, status, created_at)
    values (pub, mem_u, 'pintura da sala', 'published', now() - interval '2 days') returning id into b;
  insert into public.community_posts(community_id, author_id, body, status, created_at)
    values (pub, owner_u, 'encanamento', 'published', now() - interval '1 day') returning id into c;
  insert into public.community_post_likes(post_id, user_id) values (b, owner_u), (b, mem_u), (c, mem_u);
  set local role authenticated;
  perform public.add_community_comment(c, 'ok');

  select array_agg(l.id) into got from public.list_community_posts(pub) l;
  if got <> array[a, c, b] then raise exception 'ordem normal (fixada, depois data) errada'; end if;
  select array_agg(l.id) into got from public.list_community_posts(pub, p_sort => 'likes') l;
  if got <> array[b, c, a] then raise exception 'mais curtidas errada'; end if;
  select array_agg(l.id) into got from public.list_community_posts(pub, p_sort => 'comments') l;
  if got[1] <> c then raise exception 'mais comentadas errada'; end if;
  select array_agg(l.id) into got from public.list_community_posts(pub, p_limit => 1, p_sort => 'likes', p_offset => 1) l;
  if got <> array[c] then raise exception 'paginacao por posicao errada'; end if;
  select array_agg(l.id) into got from public.list_community_posts(pub, p_search => 'eletrica') l;
  if got <> array[a] then raise exception 'busca sem acento falhou'; end if;
  select count(*) into n from public.list_community_posts(pub, p_search => '100%') l;
  if n <> 1 then raise exception 'porcentagem tratada como curinga (%)', n; end if;
  select count(*) into n from public.list_community_posts(pub, p_search => '%') l;
  if n <> 1 then raise exception 'curinga devolveu tudo (%)', n; end if;
  select array_agg(l.id) into got from public.list_community_posts(pub, p_search => '@busca.mem') l;
  if got <> array[b] then raise exception 'busca por autor falhou'; end if;
  select array_agg(l.id) into got from public.list_community_posts(pub, p_before => now() - interval '36 hours') l;
  if got <> array[b] then raise exception 'cursor por data mudou'; end if;

  reset role;
  update public.communities set visibility = 'private' where id = pub;
  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  set local role authenticated;
  select count(*) into n from public.list_community_posts(pub, p_search => 'pintura') l;
  if n <> 0 then raise exception 'quem esta de fora achou publicacao privada'; end if;
  reset role;
end $t$;
rollback;
