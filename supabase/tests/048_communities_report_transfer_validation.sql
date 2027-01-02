-- Comunidades: denunciar publicação (visível, uma vez, não a própria) e transferir (só o dono, para membro).
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; a_u uuid; b_u uuid; pub uuid; priv uuid; p1 uuid; p2 uuid; n int;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into a_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into b_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, a_u) order by u.id limit 1;
  if b_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id in (owner_u, a_u);

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Denuncia aberta', null, 'public', 'dicas', null, null);
  priv := public.create_community('Denuncia privada', null, 'private', 'dicas', null, null);
  insert into public.community_posts(community_id, author_id, body) values (pub, owner_u, 'post aberto') returning id into p1;
  insert into public.community_posts(community_id, author_id, body) values (priv, owner_u, 'post privado') returning id into p2;
  begin perform public.report_community_post(p1, 'minha'); raise exception 'denunciou a propria';
  exception when sqlstate '22023' then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', a_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a_u::text, true);
  begin perform public.report_community_post(p1, 'ab'); raise exception 'motivo curto aceito';
  exception when sqlstate '22023' then null; end;
  begin perform public.report_community_post(p2, 'conteudo ofensivo'); raise exception 'denunciou post de privada sem ser membro';
  exception when sqlstate '42501' then null; end;
  perform public.report_community_post(p1, 'conteudo ofensivo');
  begin perform public.report_community_post(p1, 'conteudo ofensivo'); raise exception 'denuncia duplicada aceita';
  exception when sqlstate '23505' then null; end;
  select count(*) into n from public.reports where target_type = 'community_post' and target_id = p1 and reporter_id = a_u;
  if n <> 1 then raise exception 'denuncia nao gravou (%)', n; end if;

  -- transferir: estranho não, dono só para membro
  begin perform public.transfer_community_ownership(pub, a_u); raise exception 'nao-dono transferiu';
  exception when sqlstate '42501' then null; end;
  insert into public.community_members(community_id, user_id, role) values (pub, a_u, 'member');
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  begin perform public.transfer_community_ownership(pub, b_u); raise exception 'transferiu para quem nao e membro';
  exception when sqlstate '22023' then null; end;
  begin perform public.transfer_community_ownership(pub, owner_u); raise exception 'transferiu para si';
  exception when sqlstate '22023' then null; end;
  perform public.transfer_community_ownership(pub, a_u);
  if not exists (select 1 from public.communities where id = pub and owner_id = a_u) then raise exception 'dono nao mudou'; end if;
  if (select role from public.community_members where community_id = pub and user_id = a_u) <> 'owner'
     or (select role from public.community_members where community_id = pub and user_id = owner_u) <> 'moderator' then
    raise exception 'papeis depois da transferencia errados'; end if;
  begin perform public.transfer_community_ownership(pub, a_u); raise exception 'antigo dono transferiu de novo';
  exception when sqlstate '42501' then null; end;
end $t$;
rollback;
