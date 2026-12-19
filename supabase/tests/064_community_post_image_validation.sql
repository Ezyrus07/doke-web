-- Imagem na publicação: cada um envia só na própria pasta, a publicação só aceita arquivo próprio que existe,
-- e quem não vê a publicação não vê a imagem. Roda dentro de uma transação que termina em rollback.
begin;
do $t$
declare owner_u uuid; mem_u uuid; out_u uuid; pub uuid; priv uuid; f_pub text; f_priv text; f_loose text; p1 uuid; n int; blocked boolean;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into out_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mem_u) order by u.id limit 1;
  if out_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Imagens', null, 'public', 'dicas', null, null);
  reset role;
  insert into public.community_members(community_id, user_id, role) values (pub, mem_u, 'member');
  f_pub := pub::text || '/' || mem_u::text || '/' || gen_random_uuid()::text;
  f_loose := pub::text || '/' || mem_u::text || '/' || gen_random_uuid()::text;

  -- membro envia na própria pasta; na pasta de outra pessoa ou com nome livre, não
  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  set local role authenticated;
  insert into storage.objects(bucket_id, name) values ('community-post-images', f_pub);
  insert into storage.objects(bucket_id, name) values ('community-post-images', f_loose);
  blocked := false;
  begin insert into storage.objects(bucket_id, name) values ('community-post-images', pub::text || '/' || owner_u::text || '/' || gen_random_uuid()::text);
  exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'enviou na pasta de outra pessoa'; end if;
  blocked := false;
  begin insert into storage.objects(bucket_id, name) values ('community-post-images', pub::text || '/' || mem_u::text || '/foto.jpg');
  exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'nome livre aceito'; end if;

  insert into public.community_posts(community_id, author_id, body, image_path) values (pub, mem_u, 'com foto', f_pub) returning id into p1;
  select count(*) into n from public.list_community_posts(pub) l where l.id = p1 and l.image_path = f_pub;
  if n <> 1 then raise exception 'lista nao devolve a imagem'; end if;
  blocked := false;
  begin insert into public.community_posts(community_id, author_id, body, image_path)
    values (pub, mem_u, 'fantasma', pub::text || '/' || mem_u::text || '/' || gen_random_uuid()::text);
  exception when others then blocked := true; end;
  if not blocked then raise exception 'publicou imagem que nao existe'; end if;
  blocked := false;
  begin update public.community_posts set image_path = f_loose where id = p1; exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'trocou a imagem depois de publicar'; end if;

  -- usar o arquivo de outra pessoa não passa
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  blocked := false;
  begin insert into public.community_posts(community_id, author_id, body, image_path) values (pub, owner_u, 'alheia', f_loose);
  exception when check_violation then blocked := true; end;
  if not blocked then raise exception 'publicou arquivo de outra pessoa'; end if;

  -- quem não é membro não envia; vê a imagem publicada (comunidade aberta) e não o arquivo sem publicação
  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  blocked := false;
  begin insert into storage.objects(bucket_id, name) values ('community-post-images', pub::text || '/' || out_u::text || '/' || gen_random_uuid()::text);
  exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'quem nao e membro enviou'; end if;
  select count(*) into n from storage.objects where bucket_id = 'community-post-images' and name = f_pub;
  if n <> 1 then raise exception 'comunidade aberta: imagem publicada nao aparece'; end if;
  select count(*) into n from storage.objects where bucket_id = 'community-post-images' and name = f_loose;
  if n <> 0 then raise exception 'arquivo sem publicacao ficou visivel'; end if;
  reset role;

  -- fechada a comunidade, quem está de fora e o visitante deixam de ver
  update public.communities set visibility = 'private' where id = pub;
  set local role authenticated;
  select count(*) into n from storage.objects where bucket_id = 'community-post-images' and name = f_pub;
  if n <> 0 then raise exception 'comunidade privada: quem esta de fora viu a imagem'; end if;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  select count(*) into n from storage.objects where bucket_id = 'community-post-images';
  if n <> 0 then raise exception 'visitante viu imagem de comunidade privada'; end if;
  reset role;

  -- quem modera apaga o arquivo de outra pessoa; um membro qualquer, não
  perform set_config('storage.allow_delete_query', 'true', true);
  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  set local role authenticated;
  delete from storage.objects where bucket_id = 'community-post-images' and name = f_loose;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'estranho apagou arquivo'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  delete from storage.objects where bucket_id = 'community-post-images' and name = f_loose;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'quem modera nao conseguiu apagar'; end if;
  reset role;
end $t$;
rollback;
