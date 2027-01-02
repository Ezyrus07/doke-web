-- Busca de membros: nome, @, cargo, dono/moderador, sem acento; quem está de fora não vê ninguém.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mem_u uuid; out_u uuid; pub uuid; v_role uuid; n int; got uuid[];
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into out_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mem_u) order by u.id limit 1;
  if out_u is null then raise exception 'faltam contas para o teste'; end if;
  update public.user_profiles set username = 'filtro.dono', display_name = 'Zulmira' where user_id = owner_u;
  update public.user_profiles set username = 'filtro.membro', display_name = 'João Álvares' where user_id = mem_u;
  delete from public.communities where owner_id = owner_u;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Filtro', null, 'public', 'dicas', null, null);
  reset role;
  insert into public.community_members(community_id, user_id, role) values (pub, mem_u, 'member');
  set local role authenticated;
  v_role := public.create_community_role(pub, 'Síndico', array['manage_rules']);
  perform public.assign_community_role(pub, mem_u, v_role);

  select count(*) into n from public.list_community_members(pub) l;
  if n <> 2 then raise exception 'lista sem busca mudou (%)', n; end if;
  select array_agg(l.user_id) into got from public.list_community_members(pub, p_search => 'sindico') l;
  if got <> array[mem_u] then raise exception 'busca por cargo falhou'; end if;
  select array_agg(l.user_id) into got from public.list_community_members(pub, p_search => 'joao alv') l;
  if got <> array[mem_u] then raise exception 'busca por nome sem acento falhou'; end if;
  select array_agg(l.user_id) into got from public.list_community_members(pub, p_search => '@filtro.mem') l;
  if got <> array[mem_u] then raise exception 'busca por @ falhou'; end if;
  select array_agg(l.user_id) into got from public.list_community_members(pub, p_search => 'dono') l;
  if not (owner_u = any(got)) then raise exception 'busca por dono falhou'; end if;
  select count(*) into n from public.list_community_members(pub, p_search => '%') l;
  if n <> 0 then raise exception 'curinga devolveu membros (%)', n; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  select count(*) into n from public.list_community_members(pub, p_search => 'filtro') l;
  if n <> 0 then raise exception 'quem esta de fora viu membros'; end if;
  if has_function_privilege('anon', 'public.list_community_members(uuid,int,text)', 'execute') then raise exception 'visitante pode chamar'; end if;
  reset role;
end $t$;
rollback;
