-- Denúncias de comunidade: só a equipe do site lista e decide; ocultar esconde a publicação, ignorar não.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; rep_u uuid; staff_u uuid; pub uuid; p1 uuid; p2 uuid; r1 uuid; r2 uuid; n int;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into rep_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into staff_u from public.users u where u.status = 'active' and u.role = 'admin' order by u.id limit 1;
  if staff_u is null or rep_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Fila de denuncias', null, 'public', 'dicas', null, null);
  insert into public.community_posts(community_id, author_id, body) values (pub, owner_u, 'post um') returning id into p1;
  insert into public.community_posts(community_id, author_id, body) values (pub, owner_u, 'post dois') returning id into p2;

  perform set_config('request.jwt.claims', json_build_object('sub', rep_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', rep_u::text, true);
  perform public.report_community_post(p1, 'motivo um');
  perform public.report_community_post(p2, 'motivo dois');
  begin perform public.list_community_post_reports(); raise exception 'nao-equipe listou denuncias';
  exception when sqlstate '42501' then null; end;
  select r.id into r1 from public.reports r where r.target_id = p1 and r.reporter_id = rep_u;
  begin perform public.resolve_community_post_report(r1, true); raise exception 'nao-equipe decidiu';
  exception when sqlstate '42501' then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', staff_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', staff_u::text, true);
  select count(*) into n from public.list_community_post_reports() where post_id in (p1, p2);
  if n <> 2 then raise exception 'equipe nao ve as duas denuncias (%)', n; end if;
  select r.id into r2 from public.reports r where r.target_id = p2 and r.reporter_id = rep_u;
  perform public.resolve_community_post_report(r1, true);
  perform public.resolve_community_post_report(r2, false);
  if (select status from public.community_posts where id = p1) <> 'hidden' then raise exception 'ocultar nao escondeu'; end if;
  if (select status from public.community_posts where id = p2) <> 'published' then raise exception 'ignorar escondeu a publicacao'; end if;
  if (select status from public.reports where id = r1) <> 'resolved' or (select status from public.reports where id = r2) <> 'dismissed' then
    raise exception 'status das denuncias errado'; end if;
  select count(*) into n from public.list_community_post_reports() where post_id in (p1, p2);
  if n <> 0 then raise exception 'denuncias decididas continuam na fila'; end if;
  begin perform public.resolve_community_post_report(r1, true); raise exception 'decidiu duas vezes';
  exception when sqlstate '22023' then null; end;
  select count(*) into n from public.list_community_posts(pub);
  if n <> 1 then raise exception 'publicacao oculta ainda aparece na sala (%)', n; end if;
end $t$;
rollback;
