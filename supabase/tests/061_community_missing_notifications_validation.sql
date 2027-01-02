-- Avisos novos da comunidade: moderador, cargo, banimento (um aviso só) e denúncia analisada. Nada para quem agiu.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mem_u uuid; rep_u uuid; pub uuid; p1 uuid; p2 uuid; r1 uuid; r2 uuid; cargo uuid; cargo2 uuid; n int;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into rep_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mem_u) order by u.id limit 1;
  if rep_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;
  delete from public.notifications where user_id in (owner_u, mem_u, rep_u) and type like 'community\_%';

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Avisos novos', null, 'public', 'dicas', null, null);
  reset role;
  insert into public.community_members(community_id, user_id, role) values (pub, mem_u, 'member'), (pub, rep_u, 'member');
  insert into public.community_posts(community_id, author_id, body) values (pub, mem_u, 'post um') returning id into p1;
  insert into public.community_posts(community_id, author_id, body) values (pub, mem_u, 'post dois') returning id into p2;
  set local role authenticated;

  -- cargo: avisa ao dar e ao trocar; repetir o mesmo não avisa
  cargo := public.create_community_role(pub, 'Ajudante', array['moderate_posts']);
  cargo2 := public.create_community_role(pub, 'Canais', array['manage_channels']);
  perform public.assign_community_role(pub, mem_u, cargo);
  perform public.assign_community_role(pub, mem_u, cargo);
  perform public.assign_community_role(pub, mem_u, cargo2);
  reset role;
  select count(*) into n from public.notifications where user_id = mem_u and type = 'community_cargo';
  if n <> 2 then raise exception 'avisos de cargo errados (%)', n; end if;

  -- moderador: avisa ao virar; tirar não avisa
  set local role authenticated;
  perform public.set_community_member_role(pub, mem_u, 'moderator');
  perform public.set_community_member_role(pub, mem_u, 'moderator');
  perform public.set_community_member_role(pub, mem_u, 'member');
  reset role;
  select count(*) into n from public.notifications where user_id = mem_u and type = 'community_moderator';
  if n <> 1 then raise exception 'avisos de moderador errados (%)', n; end if;

  -- denúncia: ocultar e ignorar avisam quem denunciou, com textos diferentes
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', rep_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', rep_u::text, true);
  perform public.report_community_post(p1, 'motivo um');
  perform public.report_community_post(p2, 'motivo dois');
  select r.id into r1 from public.reports r where r.target_id = p1 and r.reporter_id = rep_u;
  select r.id into r2 from public.reports r where r.target_id = p2 and r.reporter_id = rep_u;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.resolve_community_report(r1, true);
  perform public.resolve_community_report(r2, false);
  reset role;
  select count(*) into n from public.notifications where user_id = rep_u and type = 'community_report' and body like '%foi ocultada.';
  if n <> 1 then raise exception 'aviso de denuncia ocultada errado (%)', n; end if;
  select count(*) into n from public.notifications where user_id = rep_u and type = 'community_report' and body like '%continua no ar.';
  if n <> 1 then raise exception 'aviso de denuncia ignorada errado (%)', n; end if;
  select count(*) into n from public.notifications where user_id = mem_u and type = 'community_report';
  if n <> 0 then raise exception 'o autor recebeu aviso de denuncia analisada'; end if;

  -- remover sem banir: só "removido"
  set local role authenticated;
  perform public.remove_community_member(pub, rep_u, false);
  reset role;
  select count(*) into n from public.notifications where user_id = rep_u and type in ('community_removal', 'community_ban');
  if n <> 1 or not exists (select 1 from public.notifications where user_id = rep_u and type = 'community_removal') then
    raise exception 'remocao simples avisou errado (%)', n; end if;

  -- banir membro: um aviso só, o de banido; banir de novo não repete
  set local role authenticated;
  perform public.remove_community_member(pub, mem_u, true);
  perform public.remove_community_member(pub, mem_u, true);
  reset role;
  select count(*) into n from public.notifications where user_id = mem_u and type in ('community_removal', 'community_ban');
  if n <> 1 or not exists (select 1 from public.notifications where user_id = mem_u and type = 'community_ban') then
    raise exception 'banimento avisou errado (%)', n; end if;

  -- quem agiu não recebeu nenhum destes avisos
  select count(*) into n from public.notifications where user_id = owner_u and type in ('community_ban', 'community_moderator', 'community_cargo', 'community_report', 'community_removal');
  if n <> 0 then raise exception 'quem agiu recebeu aviso (%)', n; end if;
end $t$;
rollback;
