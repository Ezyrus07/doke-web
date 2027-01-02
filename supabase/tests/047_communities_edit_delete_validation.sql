-- Comunidades: só o dono edita e exclui; moderador, membro e estranho são recusados.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mod_u uuid; member_u uuid; pub uuid; n int;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mod_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into member_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mod_u) order by u.id limit 1;
  if member_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Edicao original', 'Antes', 'public', 'dicas', null, null);
  insert into public.community_posts(community_id, author_id, body) values (pub, owner_u, 'ola');

  perform set_config('request.jwt.claims', json_build_object('sub', mod_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mod_u::text, true);
  insert into public.community_members(community_id, user_id, role) values (pub, mod_u, 'member');
  begin perform public.update_community(pub, 'Invasor', null, 'dicas'); raise exception 'membro editou';
  exception when sqlstate '42501' then null; end;
  begin perform public.delete_community(pub); raise exception 'membro excluiu';
  exception when sqlstate '42501' then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', member_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', member_u::text, true);
  begin perform public.update_community(pub, 'Estranho', null, 'dicas'); raise exception 'estranho editou';
  exception when sqlstate '42501' then null; end;
  begin perform public.delete_community(pub); raise exception 'estranho excluiu';
  exception when sqlstate '42501' then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  begin perform public.update_community(pub, 'ab', null, 'dicas'); raise exception 'nome curto aceito';
  exception when sqlstate '22023' then null; end;
  begin perform public.update_community(pub, 'Nome valido', null, 'outra'); raise exception 'assunto invalido aceito';
  exception when sqlstate '22023' then null; end;
  perform public.update_community(pub, '  Edicao nova  ', 'Depois', 'reforma');
  if not exists (select 1 from public.list_communities(p_id => pub) where name = 'Edicao nova' and category = 'reforma' and description = 'Depois') then
    raise exception 'edicao nao gravou'; end if;

  perform public.delete_community(pub);
  select count(*) into n from public.communities where id = pub;
  if n <> 0 then raise exception 'comunidade continua depois de excluir'; end if;
  select count(*) into n from public.community_posts where community_id = pub;
  if n <> 0 then raise exception 'publicacoes ficaram orfas'; end if;
end $t$;
rollback;
