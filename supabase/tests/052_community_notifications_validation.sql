-- Avisos da comunidade: comentar, ocultar, transferir e remover avisam; sair e excluir não.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mem_u uuid; staff_u uuid; pub uuid; p1 uuid; r1 uuid; n int;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into staff_u from public.users u where u.status = 'active' and u.role = 'admin' order by u.id limit 1;
  if mem_u is null or staff_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;
  delete from public.notifications where user_id in (owner_u, mem_u) and type like 'community\_%';

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Avisos', null, 'public', 'dicas', null, null);
  insert into public.community_posts(community_id, author_id, body) values (pub, owner_u, 'post') returning id into p1;

  -- comentário do membro avisa o autor; segundo comentário não duplica o aviso não lido
  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  insert into public.community_members(community_id, user_id, role) values (pub, mem_u, 'member');
  perform public.add_community_comment(p1, 'um');
  perform public.add_community_comment(p1, 'dois');
  perform public.report_community_post(p1, 'motivo de teste');
  reset role;
  select count(*) into n from public.notifications where user_id = owner_u and type = 'community_comment';
  if n <> 1 then raise exception 'aviso de comentario errado (%)', n; end if;
  -- comentar na própria publicação não avisa ninguém
  select count(*) into n from public.notifications where user_id = mem_u and type = 'community_comment';
  if n <> 0 then raise exception 'avisou quem comentou'; end if;

  -- equipe oculta: o autor é avisado
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', staff_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', staff_u::text, true);
  select report_id into r1 from public.list_community_post_reports() where post_id = p1;
  perform public.resolve_community_post_report(r1, true);
  reset role;
  select count(*) into n from public.notifications where user_id = owner_u and type = 'community_post_hidden';
  if n <> 1 then raise exception 'aviso de ocultar errado (%)', n; end if;

  -- transferir avisa o novo dono
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.transfer_community_ownership(pub, mem_u);
  reset role;
  select count(*) into n from public.notifications where user_id = mem_u and type = 'community_owner';
  if n <> 1 then raise exception 'aviso de transferencia errado (%)', n; end if;

  -- o novo dono remove o antigo: aviso de remoção; sair por conta própria: sem aviso
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  perform public.remove_community_member(pub, owner_u, false);
  reset role;
  select count(*) into n from public.notifications where user_id = owner_u and type = 'community_removal';
  if n <> 1 then raise exception 'aviso de remocao errado (%)', n; end if;

  -- excluir a comunidade não avisa os membros
  delete from public.notifications where user_id in (owner_u, mem_u) and type = 'community_removal';
  set local role authenticated;
  perform public.delete_community(pub);
  reset role;
  select count(*) into n from public.notifications where type = 'community_removal' and user_id in (owner_u, mem_u);
  if n <> 0 then raise exception 'excluir comunidade gerou aviso de remocao (%)', n; end if;
end $t$;
rollback;
