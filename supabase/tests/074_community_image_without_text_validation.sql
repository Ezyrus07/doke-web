-- Publicação sem texto: só com imagem e sem enquete; quem não é membro continua barrado.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; out_u uuid; com uuid; img text; blocked boolean;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into out_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  if out_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  com := public.create_community('Imagem', null, 'private', 'dicas', null, null);
  reset role;
  img := com::text || '/' || owner_u::text || '/00000000-0000-4000-8000-000000000074';
  insert into storage.objects (bucket_id, name) values ('community-post-images', img);
  set local role authenticated;

  insert into public.community_posts (community_id, author_id, body, status, image_path) values (com, owner_u, '', 'published', img);

  blocked := false;
  begin insert into public.community_posts (community_id, author_id, body, status) values (com, owner_u, '', 'published');
  exception when check_violation then blocked := true; end;
  if not blocked then raise exception 'aceitou publicacao vazia'; end if;

  blocked := false;
  begin insert into public.community_posts (community_id, author_id, body, status, image_path, poll_options) values (com, owner_u, '', 'published', img, array['a', 'b']);
  exception when check_violation then blocked := true; end;
  if not blocked then raise exception 'aceitou enquete sem pergunta'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  blocked := false;
  begin insert into public.community_posts (community_id, author_id, body, status, image_path) values (com, out_u, '', 'published', img);
  exception when others then blocked := true; end;
  if not blocked then raise exception 'quem nao e membro publicou'; end if;
  reset role;
end $t$;
rollback;
