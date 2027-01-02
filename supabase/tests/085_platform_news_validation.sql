-- Novidades: sucesso, erro e quem não tem permissão. Termina em rollback (nada fica no banco).
begin;
do $t$
declare admin_u uuid; common_u uuid; n uuid; blocked boolean; who uuid;
begin
  select u.id into admin_u from public.users u where u.status = 'active' and u.role = 'admin' order by u.id limit 1;
  select u.id into common_u from public.users u where u.status = 'active' and u.role in ('client', 'professional', 'moderator', 'support') order by (u.role in ('moderator', 'support')) desc, u.id limit 1;
  if admin_u is null or common_u is null then raise exception 'faltam contas para o teste'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', admin_u::text, true);
  set local role authenticated;
  if not public.can_edit_platform_news() then raise exception 'admin sem permissao'; end if;
  n := public.save_platform_news(null, 'update', ' Título ', 'Texto');
  if not exists (select 1 from public.list_platform_news() x where x.id = n and x.title = 'Título') then raise exception 'nao publicou'; end if;
  perform public.save_platform_news(n, 'security', 'Outro', 'Texto');
  if not exists (select 1 from public.list_platform_news() x where x.id = n and x.category = 'security') then raise exception 'nao editou'; end if;
  blocked := false;
  begin perform public.save_platform_news(null, 'update', '  ', 'x'); exception when check_violation then blocked := true; end;
  if not blocked then raise exception 'aceitou titulo vazio'; end if;
  blocked := false;
  begin perform public.save_platform_news(null, 'outra', 't', 'x'); exception when check_violation then blocked := true; end;
  if not blocked then raise exception 'aceitou categoria invalida'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', common_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', common_u::text, true);
  if public.can_edit_platform_news() then raise exception 'conta comum pode editar'; end if;
  blocked := false;
  begin perform public.save_platform_news(null, 'update', 't', 'x'); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'conta comum publicou'; end if;
  blocked := false;
  begin perform public.archive_platform_news(n); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'conta comum arquivou'; end if;
  blocked := false;
  begin perform 1 from public.platform_news; exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'tabela aberta para leitura direta'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', admin_u::text, true);
  perform public.archive_platform_news(n);
  if exists (select 1 from public.list_platform_news() x where x.id = n) then raise exception 'arquivada continua no ar'; end if;
  blocked := false;
  begin perform public.save_platform_news(n, 'update', 't', 'x'); exception when no_data_found then blocked := true; end;
  if not blocked then raise exception 'editou arquivada'; end if;
  reset role;
end $t$;
rollback;
