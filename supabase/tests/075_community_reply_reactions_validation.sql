-- Responder e reagir: sucesso, erro e quem não é membro. Termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; out_u uuid; com uuid; other uuid; first_id uuid; other_id uuid; r record; blocked boolean;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into out_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  if out_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  com := public.create_community('Respostas', null, 'private', 'dicas', null, null);
  other := public.create_community('Outra', null, 'private', 'dicas', null, null);
  insert into public.community_posts (community_id, author_id, body, status) values (com, owner_u, 'pergunta', 'published');
  insert into public.community_posts (community_id, author_id, body, status) values (other, owner_u, 'de fora', 'published');
  select p.id into first_id from public.list_community_posts(com) p;
  select p.id into other_id from public.list_community_posts(other) p;

  insert into public.community_posts (community_id, author_id, body, status, reply_to_id) values (com, owner_u, 'resposta', 'published', first_id);
  select * into r from public.list_community_posts(com) p where p.body = 'resposta';
  if r.reply_to_id is distinct from first_id or r.reply_body is distinct from 'pergunta' then raise exception 'citacao errada'; end if;

  blocked := false;
  begin insert into public.community_posts (community_id, author_id, body, status, reply_to_id) values (com, owner_u, 'x', 'published', other_id);
  exception when invalid_parameter_value then blocked := true; end;
  if not blocked then raise exception 'citou publicacao de outra comunidade'; end if;

  perform public.react_community_post(first_id, '👍');
  perform public.react_community_post(first_id, '😂');
  select * into r from public.list_community_posts(com) p where p.id = first_id;
  if r.my_reaction is distinct from '😂' or r.like_count <> 1 or r.reactions <> '{"😂": 1}'::jsonb then raise exception 'reacao nao trocou'; end if;
  perform public.react_community_post(first_id, null);
  select * into r from public.list_community_posts(com) p where p.id = first_id;
  if r.like_count <> 0 or r.my_reaction is not null then raise exception 'reacao nao saiu'; end if;

  blocked := false;
  begin perform public.react_community_post(first_id, 'x');
  exception when check_violation then blocked := true; end;
  if not blocked then raise exception 'aceitou reacao desconhecida'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  blocked := false;
  begin perform public.react_community_post(first_id, '👍');
  exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'quem nao e membro reagiu'; end if;
  reset role;
end $t$;
rollback;
