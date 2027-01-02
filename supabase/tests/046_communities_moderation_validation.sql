-- Comunidades, moderação: remover, banir, papéis e novo código. Cobre dono, moderador, membro e quem não é membro.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mod_u uuid; mod2_u uuid; member_u uuid; stranger uuid; pub uuid; priv uuid; old_code text; new_code text; n int;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mod_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into mod2_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mod_u) order by u.id limit 1;
  select u.id into member_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mod_u, mod2_u) order by u.id limit 1;
  select u.id into stranger from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mod_u, mod2_u, member_u) order by u.id limit 1;
  if stranger is null then raise exception 'faltam contas para o teste (preciso de 5)'; end if;
  delete from public.communities where owner_id = owner_u;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Moderacao aberta', null, 'public', 'dicas', null, null);
  priv := public.create_community('Moderacao privada', null, 'private', 'dicas', null, null);
  select i.code into old_code from public.community_invite_codes i where i.community_id = priv;

  -- três pessoas entram na aberta
  perform set_config('request.jwt.claims', json_build_object('sub', mod_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mod_u::text, true);
  insert into public.community_members(community_id, user_id, role) values (pub, mod_u, 'member');
  perform set_config('request.jwt.claims', json_build_object('sub', mod2_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mod2_u::text, true);
  insert into public.community_members(community_id, user_id, role) values (pub, mod2_u, 'member');
  perform set_config('request.jwt.claims', json_build_object('sub', member_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', member_u::text, true);
  insert into public.community_members(community_id, user_id, role) values (pub, member_u, 'member');

  -- membro comum não se promove nem escreve direto na tabela de papéis
  begin perform public.set_community_member_role(pub, member_u, 'moderator'); raise exception 'membro se promoveu';
  exception when sqlstate '42501' then null; end;
  update public.community_members set role = 'moderator' where community_id = pub and user_id = member_u;
  if (select role from public.community_members where community_id = pub and user_id = member_u) <> 'member' then
    raise exception 'update direto mudou o papel'; end if;
  begin perform public.remove_community_member(pub, mod_u, false); raise exception 'membro removeu alguem';
  exception when sqlstate '42501' then null; end;
  begin perform public.rotate_community_code(priv); raise exception 'membro trocou codigo';
  exception when sqlstate '42501' then null; end;

  -- dono promove dois moderadores
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.set_community_member_role(pub, mod_u, 'moderator');
  perform public.set_community_member_role(pub, mod2_u, 'moderator');
  begin perform public.set_community_member_role(pub, owner_u, 'member'); raise exception 'rebaixou o dono';
  exception when sqlstate '22023' then null; end;
  begin perform public.set_community_member_role(pub, member_u, 'owner'); raise exception 'papel owner aceito';
  exception when sqlstate '22023' then null; end;
  begin perform public.remove_community_member(pub, owner_u, true); raise exception 'removeu o dono';
  exception when sqlstate '22023' then null; end;

  -- moderador não promove, não remove outro moderador, mas bane membro comum
  perform set_config('request.jwt.claims', json_build_object('sub', mod_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mod_u::text, true);
  begin perform public.set_community_member_role(pub, member_u, 'moderator'); raise exception 'moderador promoveu';
  exception when sqlstate '42501' then null; end;
  begin perform public.remove_community_member(pub, mod2_u, false); raise exception 'moderador removeu moderador';
  exception when sqlstate '42501' then null; end;
  perform public.remove_community_member(pub, member_u, true);
  select count(*) into n from public.community_members where community_id = pub and user_id = member_u;
  if n <> 0 then raise exception 'banido continua membro'; end if;
  select count(*) into n from public.list_community_bans(pub);
  if n <> 1 then raise exception 'lista de banidos errada (%)', n; end if;

  -- banido não volta pela entrada aberta
  perform set_config('request.jwt.claims', json_build_object('sub', member_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', member_u::text, true);
  begin insert into public.community_members(community_id, user_id, role) values (pub, member_u, 'member');
    raise exception 'banido voltou';
  exception when insufficient_privilege then null; when others then if sqlerrm like 'banido%' then raise; end if; end;
  select count(*) into n from public.list_community_bans(pub);
  if n <> 0 then raise exception 'banido ve a lista de banidos'; end if;

  -- código: dono troca; o antigo deixa de valer; banido não entra pelo novo
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  new_code := public.rotate_community_code(priv);
  if new_code = old_code or new_code !~ '^[A-HJ-NP-Z2-9]{10}$' then raise exception 'codigo novo invalido'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', stranger::text, true);
  begin perform public.join_community_by_code(old_code); raise exception 'codigo antigo aceito';
  exception when sqlstate 'P0002' then null; end;
  perform public.join_community_by_code(new_code);
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.remove_community_member(priv, stranger, true);
  perform set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', stranger::text, true);
  begin perform public.join_community_by_code(new_code); raise exception 'banido entrou pelo codigo';
  exception when sqlstate '42501' then null; end;

  -- dono desbanir deixa voltar
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.unban_community_member(priv, stranger);
  perform set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', stranger::text, true);
  perform public.join_community_by_code(new_code);
  begin perform public.unban_community_member(priv, stranger); raise exception 'nao-gestor desbaniu';
  exception when sqlstate '42501' then null; end;
end $t$;
rollback;
