-- Moderação automática: links e palavras recusados para membro, liberados para quem modera; só o dono configura.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mem_u uuid; com uuid; p uuid; own_p uuid; r record; n int; blocked boolean; txt text;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  if mem_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  com := public.create_community('Filtros', null, 'public', 'dicas', null, null);
  perform public.set_community_filters(com, true, array['  Golpe ', 'ação rápida', 'c++', 'golpe', '']);
  select * into r from public.get_community_filters(com);
  if not r.block_links or cardinality(r.blocked_words) <> 3 then raise exception 'config errada: %', r.blocked_words; end if;
  blocked := false;
  begin perform public.set_community_filters(com, true, array['a']); exception when invalid_parameter_value then blocked := true; end;
  if not blocked then raise exception 'aceitou palavra de uma letra'; end if;
  blocked := false;
  begin delete from public.community_filters where community_id = com; exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'filtro apagado direto'; end if;
  insert into public.community_posts (community_id, author_id, body, status) values (com, owner_u, 'o dono pode: www.kontrat.com golpe', 'published');
  reset role;
  select id into own_p from public.community_posts where community_id = com;
  insert into public.community_members (community_id, user_id, role) values (com, mem_u, 'member');

  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  set local role authenticated;
  foreach txt in array array['veja https://x.y', 'entra em loja.com.br', 'chama wa.me/5511', 'isso é GOLPE!', 'Acao rapida hoje', 'sei c++ bem'] loop
    blocked := false;
    begin insert into public.community_posts (community_id, author_id, body, status) values (com, mem_u, txt, 'published');
    exception when invalid_parameter_value then blocked := true; end;
    if not blocked then raise exception 'passou: %', txt; end if;
  end loop;
  blocked := false;
  begin insert into public.community_posts (community_id, author_id, body, status, poll_options) values (com, mem_u, 'qual?', 'published', array['golpe', 'outro']);
  exception when invalid_parameter_value then blocked := true; end;
  if not blocked then raise exception 'passou na opcao da enquete'; end if;
  insert into public.community_posts (community_id, author_id, body, status) values (com, mem_u, 'golpes e golpear não são a palavra. Fim.Depois.', 'published');
  select id into p from public.list_community_posts(com) where author_id = mem_u;
  blocked := false;
  begin update public.community_posts set body = 'agora com golpe' where id = p; exception when invalid_parameter_value then blocked := true; end;
  if not blocked then raise exception 'edicao passou'; end if;
  blocked := false;
  begin perform public.add_community_comment(own_p, 'olha www.site.com'); exception when invalid_parameter_value then blocked := true; end;
  if not blocked then raise exception 'comentario passou'; end if;
  perform public.add_community_comment(own_p, 'comentario normal');
  select count(*) into n from public.get_community_filters(com);
  if n <> 0 then raise exception 'membro leu a lista'; end if;
  blocked := false;
  begin perform public.set_community_filters(com, false, '{}'); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'membro mudou o filtro'; end if;
  reset role;
end $t$;
rollback;
