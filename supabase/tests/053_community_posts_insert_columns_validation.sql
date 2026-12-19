-- Publicar direto só aceita comunidade, texto e título: fixar ou mudar a data pelo INSERT é recusado.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; mem_u uuid; pub uuid;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  if mem_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Colunas', null, 'public', 'dicas', null, null);
  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  insert into public.community_members(community_id, user_id, role) values (pub, mem_u, 'member');

  insert into public.community_posts(community_id, author_id, body, status) values (pub, mem_u, 'normal', 'published');
  begin insert into public.community_posts(community_id, author_id, body, status, pinned_at) values (pub, mem_u, 'fixa', 'published', now());
    raise exception 'membro fixou ao publicar';
  exception when insufficient_privilege then null; end;
  begin insert into public.community_posts(community_id, author_id, body, status, created_at) values (pub, mem_u, 'futuro', 'published', now() + interval '10 years');
    raise exception 'membro mudou a data ao publicar';
  exception when insufficient_privilege then null; end;
end $t$;
rollback;
