-- @menções: só membros citados são avisados, sem avisar quem escreveu, sem duplicar; editar avisa só os novos.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mem_u uuid; other_u uuid; out_u uuid; pub uuid; p1 uuid; c1 uuid; n int;
  h_owner text; h_mem text; h_other text; h_out text;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into other_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mem_u) order by u.id limit 1;
  select u.id into out_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mem_u, other_u) order by u.id limit 1;
  if out_u is null then raise exception 'faltam contas para o teste'; end if;
  update public.user_profiles set username = 'mencao.dono' where user_id = owner_u;
  update public.user_profiles set username = 'mencao.membro' where user_id = mem_u;
  update public.user_profiles set username = 'mencao.outro' where user_id = other_u;
  update public.user_profiles set username = 'mencao.fora' where user_id = out_u;
  select count(*) into n from public.user_profiles where username like 'mencao.%';
  if n <> 4 then raise exception 'as contas de teste nao tem perfil (%)', n; end if;
  delete from public.communities where owner_id = owner_u;
  delete from public.notifications where user_id in (owner_u, mem_u, other_u, out_u) and type like 'community\_%';

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Mencoes', null, 'public', 'dicas', null, null);
  reset role;
  insert into public.community_members(community_id, user_id, role) values (pub, mem_u, 'member'), (pub, other_u, 'member');

  set local role authenticated;
  insert into public.community_posts(community_id, author_id, body)
    values (pub, owner_u, 'Oi @Mencao.Membro. e @mencao.fora, escreva para x@mencao.outro — eu, @mencao.dono') returning id into p1;
  reset role;
  select count(*) into n from public.notifications where user_id = mem_u and type = 'community_mention';
  if n <> 1 then raise exception 'membro citado nao foi avisado (%)', n; end if;
  select count(*) into n from public.notifications where user_id in (owner_u, other_u, out_u) and type = 'community_mention';
  if n <> 0 then raise exception 'avisou quem escreveu, um e-mail ou quem nao e membro (%)', n; end if;

  -- editar avisa só quem entrou agora
  update public.notifications set read_at = now() where user_id = mem_u and type = 'community_mention';
  set local role authenticated;
  update public.community_posts set body = 'Oi @mencao.membro e @mencao.outro' where id = p1;
  reset role;
  select count(*) into n from public.notifications where user_id = mem_u and type = 'community_mention';
  if n <> 1 then raise exception 'editar avisou de novo quem ja estava citado (%)', n; end if;
  select count(*) into n from public.notifications where user_id = other_u and type = 'community_mention';
  if n <> 1 then raise exception 'editar nao avisou o novo citado (%)', n; end if;

  -- comentário: quem já recebe o aviso de comentário não recebe o de menção; o citado recebe
  delete from public.notifications where user_id in (owner_u, mem_u, other_u) and type like 'community\_%';
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  c1 := public.add_community_comment(p1, 'vejam @mencao.dono e @mencao.outro');
  reset role;
  select count(*) into n from public.notifications where user_id = owner_u and type in ('community_comment', 'community_mention');
  if n <> 1 then raise exception 'autor recebeu dois avisos (%)', n; end if;
  select count(*) into n from public.notifications where user_id = other_u and type = 'community_mention';
  if n <> 1 then raise exception 'citado no comentario nao foi avisado (%)', n; end if;
  if has_function_privilege('authenticated', 'private.community_mentioned(uuid,text)', 'execute') then raise exception 'cliente chama a funcao'; end if;
end $t$;
rollback;
