-- Eventos: só quem modera cria e exclui, só membro confirma, visitante não vê comunidade fechada.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mem_u uuid; out_u uuid; com uuid; e uuid; r record; n int; blocked boolean;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into out_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mem_u) order by u.id limit 1;
  if out_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  com := public.create_community('Eventos', null, 'private', 'dicas', null, null);
  e := public.save_community_event(com, null, '  Mutirão  ', now() + interval '3 days', ' Praça ', '');
  blocked := false;
  begin perform public.save_community_event(com, null, 'Passado', now() - interval '1 day', '', ''); exception when invalid_parameter_value then blocked := true; end;
  if not blocked then raise exception 'aceitou data passada'; end if;
  blocked := false;
  begin perform public.save_community_event(com, null, 'ab', now() + interval '1 day', '', ''); exception when invalid_parameter_value then blocked := true; end;
  if not blocked then raise exception 'aceitou titulo curto'; end if;
  perform public.save_community_event(com, e, 'Mutirão da praça', now() + interval '4 days', 'Praça', 'Levar luvas');
  blocked := false;
  begin insert into public.community_events (community_id, title, starts_at) values (com, 'direto', now() + interval '1 day'); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'evento gravado direto'; end if;
  reset role;
  insert into public.community_members (community_id, user_id, role) values (com, mem_u, 'member');

  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  set local role authenticated;
  perform public.attend_community_event(e, true);
  perform public.attend_community_event(e, true);
  select * into r from public.list_community_events(com);
  if r.title <> 'Mutirão da praça' or r.going_count <> 1 or not r.going_by_me then raise exception 'lista errada: % % %', r.title, r.going_count, r.going_by_me; end if;
  blocked := false;
  begin perform public.save_community_event(com, null, 'Do membro', now() + interval '1 day', '', ''); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'membro criou evento'; end if;
  blocked := false;
  begin perform public.delete_community_event(e); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'membro excluiu evento'; end if;
  perform public.attend_community_event(e, false);
  select * into r from public.list_community_events(com);
  if r.going_count <> 0 or r.going_by_me then raise exception 'presenca nao saiu'; end if;
  perform public.attend_community_event(e, true);

  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  select count(*) into n from public.list_community_events(com);
  if n <> 0 then raise exception 'quem nao e membro viu comunidade fechada'; end if;
  blocked := false;
  begin perform public.attend_community_event(e, true); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'quem nao e membro confirmou'; end if;
  reset role;

  delete from public.community_members where community_id = com and user_id = mem_u;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  select * into r from public.list_community_events(com);
  if r.going_count <> 0 then raise exception 'quem saiu continua contando'; end if;
  perform public.delete_community_event(e);
  select count(*) into n from public.list_community_events(com);
  if n <> 0 then raise exception 'evento nao saiu'; end if;
  reset role;
end $t$;
rollback;
