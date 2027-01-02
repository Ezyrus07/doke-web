-- Categoria de serviço: só o dono muda, só valores da lista, comunidade fechada não revela a quem é de fora.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; out_u uuid; com uuid; blocked boolean;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into out_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  if out_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  com := public.create_community('Categoria', null, 'private', 'dicas', null, null);
  if public.community_service_category(com) is not null then raise exception 'nasceu com categoria'; end if;
  perform public.set_community_service_category(com, 'Elétrica');
  if public.community_service_category(com) is distinct from 'Elétrica' then raise exception 'nao gravou'; end if;
  blocked := false;
  begin perform public.set_community_service_category(com, 'Outra'); exception when check_violation then blocked := true; end;
  if not blocked then raise exception 'aceitou valor fora da lista'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  if public.community_service_category(com) is not null then raise exception 'quem e de fora leu comunidade fechada'; end if;
  blocked := false;
  begin perform public.set_community_service_category(com, 'Pintura'); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'quem nao e dono mudou'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.set_community_service_category(com, '');
  if public.community_service_category(com) is not null then raise exception 'nao tirou'; end if;
  reset role;
end $t$;
rollback;
