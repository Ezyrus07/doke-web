-- Capa da comunidade: só o dono grava e envia; o arquivo precisa ser da própria pasta e existir;
-- a imagem de comunidade privada não aparece para quem não é membro. Roda numa transação que termina em rollback.
begin;
do $t$
declare owner_u uuid; mem_u uuid; out_u uuid; pub uuid; priv uuid; other_pub uuid;
        f_pub text; f_priv text; f_other text; n int; old text;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mem_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into out_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mem_u) order by u.id limit 1;
  if out_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id in (owner_u, mem_u);

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Capa publica', null, 'public', 'dicas', null, null);
  priv := public.create_community('Capa privada', null, 'private', 'dicas', null, null);
  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  other_pub := public.create_community('Outra publica', null, 'public', 'dicas', null, null);
  -- Os membros entram como administrador do teste: a RLS exige o código de convite para entrar sozinho numa privada.
  reset role;
  insert into public.community_members(community_id, user_id, role) values (pub, mem_u, 'member');
  insert into public.community_members(community_id, user_id, role) values (priv, mem_u, 'member');
  set local role authenticated;

  f_pub := pub::text || '/' || gen_random_uuid()::text;
  f_priv := priv::text || '/' || gen_random_uuid()::text;
  f_other := other_pub::text || '/' || gen_random_uuid()::text;

  -- Membro comum não envia arquivo na pasta de outra comunidade nem grava capa.
  begin insert into storage.objects(bucket_id, name) values ('community-covers', f_pub);
    raise exception 'membro enviou capa';
  exception when insufficient_privilege then null; end;
  begin perform public.set_community_cover(pub, f_pub);
    raise exception 'membro gravou capa';
  exception when others then if sqlerrm <> 'DOKE_COMMUNITY_NOT_ALLOWED' then raise; end if; end;

  -- Dono envia e grava; o primeiro caminho antigo é nulo.
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  insert into storage.objects(bucket_id, name) values ('community-covers', f_pub);
  insert into storage.objects(bucket_id, name) values ('community-covers', f_priv);
  old := public.set_community_cover(pub, f_pub);
  if old is not null then raise exception 'capa antiga deveria ser nula'; end if;
  perform public.set_community_cover(priv, f_priv);
  if (select cover_path from public.list_communities(null, null, 'all', pub) limit 1) is distinct from f_pub then
    raise exception 'list_communities nao devolveu a capa'; end if;

  -- Caminhos recusados: pasta de outra comunidade, arquivo que não existe, formato inválido.
  begin perform public.set_community_cover(pub, f_priv); raise exception 'capa de outra pasta aceita';
  exception when others then if sqlerrm <> 'DOKE_COMMUNITY_INVALID_COVER' then raise; end if; end;
  begin perform public.set_community_cover(pub, pub::text || '/' || gen_random_uuid()::text); raise exception 'arquivo inexistente aceito';
  exception when others then if sqlerrm <> 'DOKE_COMMUNITY_INVALID_COVER' then raise; end if; end;
  begin perform public.set_community_cover(pub, 'qualquer-coisa'); raise exception 'formato invalido aceito';
  exception when others then if sqlerrm <> 'DOKE_COMMUNITY_INVALID_COVER' then raise; end if; end;
  -- O UPDATE direto também não aponta para a pasta de outra comunidade.
  begin update public.communities set cover_path = f_priv where id = pub; raise exception 'update direto aceitou pasta alheia';
  exception when check_violation then null; end;
  -- Dono não envia arquivo para a pasta de uma comunidade que não é dele.
  begin insert into storage.objects(bucket_id, name) values ('community-covers', f_other); raise exception 'dono enviou na pasta alheia';
  exception when insufficient_privilege then null; end;
  -- Nome fora do formato é recusado.
  begin insert into storage.objects(bucket_id, name) values ('community-covers', pub::text || '/capa.jpg'); raise exception 'nome livre aceito';
  exception when insufficient_privilege then null; end;

  -- Quem lê: visitante só vê a da pública; estranho idem; membro vê a da privada.
  set local role anon;
  select count(*) into n from storage.objects where bucket_id = 'community-covers' and name = f_pub;
  if n <> 1 then raise exception 'visitante nao viu capa de comunidade publica'; end if;
  select count(*) into n from storage.objects where bucket_id = 'community-covers' and name = f_priv;
  if n <> 0 then raise exception 'visitante viu capa de comunidade privada'; end if;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  select count(*) into n from storage.objects where bucket_id = 'community-covers' and name = f_priv;
  if n <> 0 then raise exception 'estranho viu capa de comunidade privada'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', mem_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mem_u::text, true);
  select count(*) into n from storage.objects where bucket_id = 'community-covers' and name = f_priv;
  if n <> 1 then raise exception 'membro nao viu capa de comunidade privada'; end if;

  -- Só o dono: moderação da plataforma (role moderator) também não envia nem grava capa.
  reset role;
  update public.users set role = 'moderator' where id = out_u;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  begin insert into storage.objects(bucket_id, name) values ('community-covers', pub::text || '/' || gen_random_uuid()::text); raise exception 'moderacao enviou capa';
  exception when insufficient_privilege then null; end;
  begin perform public.set_community_cover(pub, f_pub); raise exception 'moderacao gravou capa';
  exception when others then if sqlerrm <> 'DOKE_COMMUNITY_NOT_ALLOWED' then raise; end if; end;

  -- Remover a capa devolve o caminho antigo (o app apaga o arquivo pela API de Storage: o Supabase proíbe delete direto em storage.objects).
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  old := public.set_community_cover(pub, null);
  if old is distinct from f_pub then raise exception 'remover nao devolveu o caminho antigo'; end if;
  if (select cover_path from public.list_communities(null, null, 'all', pub) limit 1) is not null then
    raise exception 'capa removida continua na lista'; end if;
end $t$;
rollback;
