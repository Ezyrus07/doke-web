-- Canais da comunidade: canal padrão automático, criar/editar/excluir só para quem gerencia, "só leitura", limite de 10, nome sem repetir,
-- publicação sempre num canal da própria comunidade, excluir um canal leva as publicações para o padrão, sem acesso direto à tabela.
-- Roda numa transação que termina em rollback.
begin;
do $t$
declare owner_u uuid; mod_u uuid; user_u uuid; pub uuid; priv uuid; def uuid; avisos uuid; priv_def uuid; n int; post_id uuid; moved_id uuid; s text;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mod_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into user_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mod_u) order by u.id limit 1;
  if user_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id in (owner_u, mod_u, user_u);

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Canais pública', null, 'public', 'dicas', null, null);
  priv := public.create_community('Canais privada', null, 'private', 'dicas', null, null);

  -- Toda comunidade nasce com o canal padrão.
  select count(*) into n from public.list_community_channels(pub);
  if n <> 1 then raise exception 'esperava 1 canal, veio %', n; end if;
  select id into def from public.list_community_channels(pub) where is_default and name = 'Publicações' and not read_only;
  if def is null then raise exception 'canal padrao nao nasceu certo'; end if;
  select id into priv_def from public.list_community_channels(priv) where is_default;

  -- Publicação sem canal (cliente antigo) vai para o padrão.
  insert into public.community_posts(community_id, author_id, body, title, status) values (pub, owner_u, 'sem canal', 'x', 'published') returning id into post_id;
  reset role;
  if (select channel_id from public.community_posts where id = post_id) <> def then raise exception 'publicacao sem canal nao foi para o padrao'; end if;
  set local role authenticated;

  -- O dono cria um canal só leitura; a lista traz o padrão primeiro.
  avisos := public.create_community_channel(pub, '  Avisos  ', true);
  if (select name from public.list_community_channels(pub) where id = avisos) <> 'Avisos' then raise exception 'nome nao foi aparado'; end if;
  if (select name from public.list_community_channels(pub) limit 1) <> 'Publicações' then raise exception 'o padrao deveria vir primeiro'; end if;

  -- Entradas inválidas: nome repetido (sem diferenciar maiúscula), curto, longo; padrão não fica só leitura.
  begin perform public.create_community_channel(pub, 'avisos', false); raise exception 'aceitou nome repetido';
  exception when unique_violation then null; end;
  begin perform public.create_community_channel(pub, 'a', false); raise exception 'aceitou nome curto';
  exception when invalid_parameter_value then null; end;
  begin perform public.create_community_channel(pub, repeat('x', 31), false); raise exception 'aceitou nome longo';
  exception when invalid_parameter_value then null; end;
  begin perform public.update_community_channel(def, 'Publicações', true); raise exception 'padrao ficou so leitura';
  exception when invalid_parameter_value then null; end;

  -- O dono publica no canal só leitura.
  insert into public.community_posts(community_id, author_id, body, title, status, channel_id) values (pub, owner_u, 'aviso do dono', 'x', 'published', avisos);

  -- Membro comum: publica no padrão, não no só leitura, não no canal de outra comunidade; não gerencia canais.
  perform set_config('request.jwt.claims', json_build_object('sub', user_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', user_u::text, true);
  insert into public.community_members(community_id, user_id, role) values (pub, user_u, 'member');
  insert into public.community_posts(community_id, author_id, body, title, status, channel_id) values (pub, user_u, 'membro no padrao', 'x', 'published', def);
  begin insert into public.community_posts(community_id, author_id, body, title, status, channel_id) values (pub, user_u, 'membro no so leitura', 'x', 'published', avisos); raise exception 'membro publicou no so leitura';
  exception when insufficient_privilege then null; end;
  begin insert into public.community_posts(community_id, author_id, body, title, status, channel_id) values (pub, user_u, 'canal alheio', 'x', 'published', priv_def); raise exception 'publicou em canal de outra comunidade';
  exception when invalid_parameter_value then null; end;
  begin perform public.create_community_channel(pub, 'Do membro', false); raise exception 'membro criou canal';
  exception when insufficient_privilege then null; end;
  begin perform public.update_community_channel(avisos, 'Do membro', false); raise exception 'membro editou canal';
  exception when insufficient_privilege then null; end;
  begin perform public.delete_community_channel(avisos); raise exception 'membro excluiu canal';
  exception when insufficient_privilege then null; end;
  -- Autor não troca a publicação de canal depois de publicar.
  select id into post_id from public.community_posts where author_id = user_u and body = 'membro no padrao';
  begin update public.community_posts set channel_id = avisos where id = post_id; raise exception 'autor trocou o canal';
  exception when insufficient_privilege then null; end;
  -- Visitante de comunidade privada não vê os canais; da pública vê.
  select count(*) into n from public.list_community_channels(priv);
  if n <> 0 then raise exception 'visitante viu canais da privada'; end if;
  select count(*) into n from public.list_community_channels(pub);
  if n <> 2 then raise exception 'visitante deveria ver os 2 canais da publica'; end if;

  -- Moderador da comunidade publica no só leitura e gerencia canais.
  reset role;
  insert into public.community_members(community_id, user_id, role) values (pub, mod_u, 'moderator');
  perform set_config('request.jwt.claims', json_build_object('sub', mod_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mod_u::text, true);
  set local role authenticated;
  insert into public.community_posts(community_id, author_id, body, title, status, channel_id) values (pub, mod_u, 'aviso do moderador', 'x', 'published', avisos);
  perform public.create_community_channel(pub, 'Dúvidas', false);

  -- Listar publicações por canal.
  select count(*) into n from public.list_community_posts(pub, 50, null, avisos);
  if n <> 2 then raise exception 'canal Avisos deveria ter 2 publicacoes, veio %', n; end if;
  select count(*) into n from public.list_community_posts(pub, 50, null, def);
  if n <> 2 then raise exception 'canal padrao deveria ter 2 publicacoes, veio %', n; end if;
  select count(*) into n from public.list_community_posts(pub, 50);
  if n <> 4 then raise exception 'sem filtro deveria trazer 4, veio %', n; end if;

  -- O dono tira o "só leitura": o membro passa a publicar. Voltar a ligar fecha de novo.
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.update_community_channel(avisos, 'Anúncios', false);
  perform set_config('request.jwt.claims', json_build_object('sub', user_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', user_u::text, true);
  insert into public.community_posts(community_id, author_id, body, title, status, channel_id) values (pub, user_u, 'agora pode', 'x', 'published', avisos) returning id into moved_id;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.update_community_channel(avisos, 'Anúncios', true);
  perform set_config('request.jwt.claims', json_build_object('sub', user_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', user_u::text, true);
  begin insert into public.community_posts(community_id, author_id, body, title, status, channel_id) values (pub, user_u, 'fechou de novo', 'x', 'published', avisos); raise exception 'membro publicou depois de fechar';
  exception when insufficient_privilege then null; end;

  -- Limite de 10 canais por comunidade (já são 3: Publicações, Anúncios, Dúvidas).
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  for n in 4..10 loop perform public.create_community_channel(pub, 'Canal ' || n, false); end loop;
  begin perform public.create_community_channel(pub, 'Canal 11', false); raise exception 'passou de 10 canais';
  exception when program_limit_exceeded then null; end;

  -- Excluir um canal leva as publicações para o padrão; o padrão não se exclui.
  perform public.delete_community_channel(avisos);
  reset role;
  if (select channel_id from public.community_posts where id = moved_id) <> def then raise exception 'publicacao nao foi para o padrao'; end if;
  select count(*) into n from public.community_posts where community_id = pub;
  if n <> 5 then raise exception 'publicacoes se perderam, veio %', n; end if;
  set local role authenticated;
  begin perform public.delete_community_channel(def); raise exception 'excluiu o padrao';
  exception when invalid_parameter_value then null; end;

  -- O padrão pode mudar de nome.
  perform public.update_community_channel(def, 'Geral', false);
  if (select name from public.list_community_channels(pub) where id = def) <> 'Geral' then raise exception 'padrao nao mudou de nome'; end if;

  -- Sem acesso direto à tabela.
  begin perform 1 from public.community_channels limit 1; raise exception 'leu a tabela direto';
  exception when insufficient_privilege then null; end;
  begin insert into public.community_channels(community_id, name) values (pub, 'Direto'); raise exception 'gravou direto';
  exception when insufficient_privilege then null; end;

  -- Conta não ativa não cria canal; ao voltar a ativa, cria (já tem 9 canais, cabe mais um).
  reset role;
  update public.users set status = 'suspended' where id = owner_u;
  set local role authenticated;
  begin perform public.create_community_channel(pub, 'Suspenso', false); raise exception 'conta suspensa criou canal';
  exception when insufficient_privilege then null; end;
  reset role;
  update public.users set status = 'active' where id = owner_u;
  set local role authenticated;
  perform public.create_community_channel(pub, 'Volta', false);

  -- Sem login: lê os canais da pública, não gerencia.
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  perform public.list_community_channels(pub);
  begin perform public.create_community_channel(pub, 'Anonimo', false); raise exception 'anonimo criou canal';
  exception when insufficient_privilege then null; end;

  -- Excluir a comunidade leva canais e publicações juntos, sem erro de vínculo.
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  perform public.delete_community(pub);
  reset role;
  if exists (select 1 from public.community_channels where community_id = pub) or exists (select 1 from public.community_posts where community_id = pub) then
    raise exception 'canais ou publicacoes ficaram orfaos'; end if;
end
$t$;
rollback;
