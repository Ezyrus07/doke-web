-- Cor e vários cargos: sucesso, erro e quem não pode. Termina em rollback.
begin;
do $t$
declare owner_u uuid; mem uuid; com uuid; a uuid; b uuid; code text; blocked boolean;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  if mem is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  com := public.create_community('Cores', null, 'public', 'dicas', null, null);
  a := public.create_community_role(com, 'Alfa', array['manage_rules'], '#b3261e');
  b := public.create_community_role(com, 'Beta', array['manage_channels'], null);
  blocked := false;
  begin perform public.create_community_role(com, 'Gama', array[]::text[], 'red');
  exception when check_violation then blocked := true; end;
  if not blocked then raise exception 'aceitou cor de fora da lista'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', mem, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem::text, true);
  insert into public.community_members (community_id, user_id, role) values (com, mem, 'member');
  blocked := false;
  begin perform public.assign_community_role(com, mem, a);
  exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'membro deu cargo a si mesmo'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.assign_community_role(com, mem, a);
  perform public.assign_community_role(com, mem, b);
  if (select count(*) from public.list_community_member_roles(com) where user_id = mem) <> 2 then raise exception 'nao ficou com dois cargos'; end if;
  if (select count(*) from public.list_community_members(com) where user_id = mem) <> 1 then raise exception 'membro repetido'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', mem, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem::text, true);
  if not public.my_community_permissions(com) @> array['manage_rules', 'manage_channels'] then raise exception 'permissoes nao somaram'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.assign_community_role(com, mem, a, true);
  if (select count(*) from public.list_community_member_roles(com) where user_id = mem) <> 1 then raise exception 'nao tirou so um'; end if;
  reset role;
end $t$;
rollback;
