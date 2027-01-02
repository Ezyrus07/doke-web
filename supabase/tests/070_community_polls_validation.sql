-- Enquetes: 2 a 4 opções, um voto por membro, só contagens, pergunta travada com voto.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mem_u uuid; out_u uuid; com uuid; p uuid; plain uuid; r record; n int; blocked boolean; bad text;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into out_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mem_u) order by u.id limit 1;
  if out_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  com := public.create_community('Enquetes', null, 'public', 'dicas', null, null);
  insert into public.community_posts (community_id, author_id, body, status, poll_options) values (com, owner_u, 'Qual dia?', 'published', array['  Sábado ', 'Domingo']);
  insert into public.community_posts (community_id, author_id, body, status) values (com, owner_u, 'sem enquete', 'published');
  foreach bad in array array['{um}', '{a,b,c,d,e}', '{a," "}', '{a,A}', '{a,NULL}'] loop
    blocked := false;
    begin insert into public.community_posts (community_id, author_id, body, status, poll_options) values (com, owner_u, 'ruim', 'published', bad::text[]);
    exception when invalid_parameter_value then blocked := true; end;
    if not blocked then raise exception 'aceitou opcoes %', bad; end if;
  end loop;
  reset role;
  select id into p from public.community_posts where community_id = com and body = 'Qual dia?';
  select id into plain from public.community_posts where community_id = com and body = 'sem enquete';
  insert into public.community_members (community_id, user_id, role) values (com, mem_u, 'member');

  set local role authenticated;
  update public.community_posts set body = 'Qual dia fica melhor?' where id = p;
  perform public.vote_community_poll(p, 0::smallint);
  perform public.vote_community_poll(p, 1::smallint);
  blocked := false;
  begin update public.community_posts set body = 'outra pergunta' where id = p; exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'pergunta mudou com voto'; end if;
  blocked := false;
  begin update public.community_posts set poll_options = array['x','y'] where id = p; exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'cliente mudou as opcoes'; end if;
  blocked := false;
  begin insert into public.community_poll_votes (post_id, user_id, option_index) values (p, owner_u, 0); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'voto gravado direto'; end if;
  blocked := false;
  begin perform public.vote_community_poll(p, 2::smallint); exception when invalid_parameter_value then blocked := true; end;
  if not blocked then raise exception 'voto em opcao que nao existe'; end if;
  blocked := false;
  begin perform public.vote_community_poll(plain, 0::smallint); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'votou em publicacao sem enquete'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  perform public.vote_community_poll(p, 1::smallint);
  select * into r from public.list_community_posts(com) x where x.id = p;
  if r.poll_options <> array['Sábado', 'Domingo'] or r.poll_votes <> array[0, 2] or r.my_vote <> 1 then
    raise exception 'contagem errada: % % %', r.poll_options, r.poll_votes, r.my_vote; end if;
  perform public.vote_community_poll(p, null);
  select * into r from public.list_community_posts(com) x where x.id = p;
  if r.poll_votes <> array[0, 1] or r.my_vote is not null then raise exception 'voto nao saiu: % %', r.poll_votes, r.my_vote; end if;
  select * into r from public.list_community_posts(com) x where x.id = plain;
  if r.poll_options is not null or r.poll_votes is not null then raise exception 'publicacao comum ganhou enquete'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  blocked := false;
  begin perform public.vote_community_poll(p, 0::smallint); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'quem nao e membro votou'; end if;
  reset role;
  delete from public.community_posts where id = p;
  select count(*) into n from public.community_poll_votes where post_id = p;
  if n <> 0 then raise exception 'sobrou voto'; end if;
end $t$;
rollback;
