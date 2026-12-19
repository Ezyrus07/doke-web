-- Denúncias para quem modera a comunidade: dono, moderador e cargo com "moderar publicações" veem e decidem só as da própria
-- comunidade; membro comum, cargo sem a permissão, outra comunidade e visitante não. Quem denunciou não aparece.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mod_u uuid; holder uuid; other_u uuid; rep_u uuid; pub uuid; pub2 uuid; p1 uuid; p2 uuid; p3 uuid; p_other uuid; r1 uuid; r2 uuid; r3 uuid; r_other uuid; r_role uuid; r_chan uuid; n int;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mod_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into holder from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mod_u) order by u.id limit 1;
  select u.id into other_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mod_u, holder) order by u.id limit 1;
  select u.id into rep_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mod_u, holder, other_u) order by u.id limit 1;
  if rep_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id in (owner_u, other_u);

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Denuncias do gerente', null, 'public', 'dicas', null, null);
  perform set_config('request.jwt.claims', json_build_object('sub', other_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', other_u::text, true);
  pub2 := public.create_community('Outra comunidade', null, 'public', 'dicas', null, null);
  reset role;
  insert into public.community_members(community_id, user_id, role) values (pub, mod_u, 'moderator'), (pub, holder, 'member'), (pub, rep_u, 'member');
  insert into public.community_posts(community_id, author_id, body) values (pub, holder, 'post um') returning id into p1;
  insert into public.community_posts(community_id, author_id, body) values (pub, holder, 'post dois') returning id into p2;
  insert into public.community_posts(community_id, author_id, body) values (pub, holder, 'post tres') returning id into p3;
  insert into public.community_posts(community_id, author_id, body) values (pub2, other_u, 'post de outra comunidade') returning id into p_other;
  insert into public.community_roles(community_id, name, permissions) values (pub, 'Modera', array['moderate_posts']) returning id into r_role;
  insert into public.community_roles(community_id, name, permissions) values (pub, 'So canais', array['manage_channels']) returning id into r_chan;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', rep_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', rep_u::text, true);
  perform public.report_community_post(p1, 'motivo um');
  perform public.report_community_post(p2, 'motivo dois');
  perform public.report_community_post(p3, 'motivo tres');
  perform public.report_community_post(p_other, 'motivo de outra');
  select r.id into r1 from public.reports r where r.target_id = p1 and r.reporter_id = rep_u;
  select r.id into r2 from public.reports r where r.target_id = p2 and r.reporter_id = rep_u;
  select r.id into r3 from public.reports r where r.target_id = p3 and r.reporter_id = rep_u;
  select r.id into r_other from public.reports r where r.target_id = p_other and r.reporter_id = rep_u;

  -- Membro comum: fila vazia e não decide.
  select count(*) into n from public.list_community_reports(pub);
  if n <> 0 then raise exception 'membro comum viu denuncias (%)', n; end if;
  begin perform public.resolve_community_report(r1, true); raise exception 'membro comum decidiu';
  exception when insufficient_privilege then null; end;

  -- Cargo sem a permissão: nada.
  reset role;
  insert into public.community_member_roles(community_id, user_id, role_id) values (pub, holder, r_chan);
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', holder, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', holder::text, true);
  select count(*) into n from public.list_community_reports(pub);
  if n <> 0 then raise exception 'cargo sem permissao viu denuncias'; end if;
  begin perform public.resolve_community_report(r1, true); raise exception 'cargo sem permissao decidiu';
  exception when insufficient_privilege then null; end;

  -- Visitante: sem acesso à função.
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  begin perform public.list_community_reports(pub); raise exception 'visitante listou';
  exception when insufficient_privilege then null; end;
  begin perform public.resolve_community_report(r1, true); raise exception 'visitante decidiu';
  exception when insufficient_privilege then null; end;
  reset role;

  -- Dono: vê as três da própria comunidade, nunca a de outra, e não vê quem denunciou.
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  select count(*) into n from public.list_community_reports(pub);
  if n <> 3 then raise exception 'dono deveria ver 3 denuncias, viu %', n; end if;
  if exists (select 1 from information_schema.parameters where specific_schema = 'public' and specific_name like 'list_community_reports%' and parameter_name = 'reporter_id') then
    raise exception 'a fila expoe quem denunciou'; end if;
  begin perform public.resolve_community_report(r_other, true); raise exception 'dono decidiu denuncia de outra comunidade';
  exception when insufficient_privilege then null; end;
  perform public.resolve_community_report(r1, true);
  perform public.resolve_community_report(r2, false);
  if (select status from public.community_posts where id = p1) <> 'hidden' then raise exception 'ocultar nao escondeu'; end if;
  if (select status from public.community_posts where id = p2) <> 'published' then raise exception 'ignorar escondeu a publicacao'; end if;
  begin perform public.resolve_community_report(r1, true); raise exception 'decidiu duas vezes';
  exception when insufficient_privilege then null; end;
  select count(*) into n from public.list_community_reports(pub);
  if n <> 1 then raise exception 'sobrou % denuncia(s) na fila, deveria ser 1', n; end if;

  -- Moderador e cargo com a permissão também decidem.
  perform set_config('request.jwt.claims', json_build_object('sub', mod_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mod_u::text, true);
  select count(*) into n from public.list_community_reports(pub);
  if n <> 1 then raise exception 'moderador nao viu a denuncia'; end if;
  reset role;
  update public.community_member_roles set role_id = r_role where community_id = pub and user_id = holder;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', holder, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', holder::text, true);
  select count(*) into n from public.list_community_reports(pub);
  if n <> 1 then raise exception 'cargo com permissao nao viu a denuncia'; end if;
  perform public.resolve_community_report(r3, true);
  if (select status from public.community_posts where id = p3) <> 'hidden' then raise exception 'cargo nao conseguiu ocultar'; end if;
  select count(*) into n from public.list_community_reports(pub);
  if n <> 0 then raise exception 'fila nao esvaziou'; end if;
end $t$;
rollback;
