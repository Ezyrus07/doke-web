-- Boas-vindas: sucesso, erro e quem não pode. Termina em rollback (nada fica no banco).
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
  com := public.create_community('Boas-vindas', null, 'private', 'dicas', null, null);

  perform public.set_community_welcome(com, '  Ola, vizinho  ');
  if public.get_community_welcome(com) is distinct from 'Ola, vizinho' then raise exception 'mensagem nao voltou'; end if;

  blocked := false;
  begin perform public.set_community_welcome(com, repeat('a', 501));
  exception when invalid_parameter_value then blocked := true; end;
  if not blocked then raise exception 'aceitou mensagem longa'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  if public.get_community_welcome(com) is not null then raise exception 'quem nao e membro leu'; end if;
  blocked := false;
  begin perform public.set_community_welcome(com, 'invadi');
  exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'quem nao e dono gravou'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.set_community_welcome(com, ' ');
  if public.get_community_welcome(com) is not null then raise exception 'vazio nao voltou ao padrao'; end if;
  reset role;
end $t$;
rollback;
