-- Cargos da comunidade: só o dono (ou a equipe) cria cargos e os dá; cada permissão libera só o que diz; cargo não escala para dar cargo nem
-- promover; moderador e dono continuam podendo tudo; sem acesso direto às tabelas; excluir cargo, sair ou ser banido limpam a atribuição.
-- Roda numa transação que termina em rollback.
begin;
do $t$
declare owner_u uuid; mod_u uuid; holder uuid; plain uuid; pub uuid; def uuid; avisos uuid; r_all uuid; r_chan uuid; r_none uuid; n int; post_plain uuid; perms text[]; comment_id uuid; extra_ch uuid;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mod_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into holder from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mod_u) order by u.id limit 1;
  select u.id into plain from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mod_u, holder) order by u.id limit 1;
  if plain is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id in (owner_u, mod_u, holder, plain);

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Cargos pública', null, 'public', 'dicas', null, null);
  select id into def from public.list_community_channels(pub) where is_default;
  avisos := public.create_community_channel(pub, 'Avisos', true);
  reset role;
  insert into public.community_members(community_id, user_id, role) values (pub, mod_u, 'moderator'), (pub, holder, 'member'), (pub, plain, 'member');
  insert into public.community_posts(community_id, author_id, body, title, status, channel_id) values (pub, plain, 'post da pessoa comum', 'x', 'published', def) returning id into post_plain;
  insert into public.community_post_comments(post_id, author_id, body) values (post_plain, plain, 'comentario da pessoa comum') returning id into comment_id;
  set local role authenticated;

  -- O dono cria cargos: limpa duplicatas, ordena; entradas inválidas são recusadas.
  r_all := public.create_community_role(pub, '  Ajudante  ', array['manage_channels', 'manage_rules', 'moderate_posts', 'manage_members', 'post_read_only', 'manage_rules']);
  r_chan := public.create_community_role(pub, 'Canais', array['manage_channels']);
  r_none := public.create_community_role(pub, 'Só etiqueta', '{}');
  select permissions into perms from public.list_community_roles(pub) where id = r_all;
  if cardinality(perms) <> 5 then raise exception 'permissoes duplicadas nao foram limpas: %', perms; end if;
  if (select name from public.list_community_roles(pub) where id = r_all) <> 'Ajudante' then raise exception 'nome nao foi aparado'; end if;
  begin perform public.create_community_role(pub, 'ajudante', '{}'); raise exception 'aceitou nome repetido';
  exception when unique_violation then null; end;
  begin perform public.create_community_role(pub, 'a', '{}'); raise exception 'aceitou nome curto';
  exception when invalid_parameter_value then null; end;
  begin perform public.create_community_role(pub, repeat('x', 25), '{}'); raise exception 'aceitou nome longo';
  exception when invalid_parameter_value then null; end;
  begin perform public.create_community_role(pub, 'Invasor', array['manage_everything']); raise exception 'aceitou permissao inexistente';
  exception when invalid_parameter_value then null; end;
  begin perform public.create_community_role(pub, 'Nulo', null); raise exception 'aceitou permissoes nulas';
  exception when invalid_parameter_value then null; end;

  -- Dar cargo: só a membro comum; nao a moderador nem ao dono; cargo de outra comunidade é recusado.
  perform public.assign_community_role(pub, holder, r_chan);
  select count(*) into n from public.list_community_members(pub, 50) where user_id = holder and role_id = r_chan and role_name = 'Canais';
  if n <> 1 then raise exception 'a lista de membros nao traz o cargo'; end if;
  begin perform public.assign_community_role(pub, mod_u, r_chan); raise exception 'deu cargo a moderador';
  exception when invalid_parameter_value then null; end;
  begin perform public.assign_community_role(pub, owner_u, r_chan); raise exception 'deu cargo ao dono';
  exception when invalid_parameter_value then null; end;
  begin perform public.assign_community_role(pub, plain, gen_random_uuid()); raise exception 'aceitou cargo inexistente';
  exception when invalid_parameter_value then null; end;

  -- O dono tem todas as permissões; quem nao é da comunidade, nenhuma.
  if cardinality(public.my_community_permissions(pub)) <> 5 then raise exception 'dono deveria ter 5 permissoes'; end if;

  -- Quem tem o cargo "Canais": gerencia canais e SÓ isso.
  perform set_config('request.jwt.claims', json_build_object('sub', holder, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', holder::text, true);
  if public.my_community_permissions(pub) <> array['manage_channels'] then raise exception 'permissoes do portador erradas: %', public.my_community_permissions(pub); end if;
  extra_ch := public.create_community_channel(pub, 'Do portador', false);
  perform public.update_community_channel(extra_ch, 'Do portador 2', true);
  perform public.delete_community_channel(extra_ch);
  begin perform public.save_community_rules(pub, '[{"title":"Regra do portador"}]'::jsonb); raise exception 'portador editou regras sem permissao';
  exception when insufficient_privilege then null; end;
  begin perform public.pin_community_post(post_plain, true); raise exception 'portador fixou sem permissao';
  exception when insufficient_privilege then null; end;
  begin perform public.delete_community_comment(comment_id); raise exception 'portador apagou comentario sem permissao';
  exception when insufficient_privilege then null; end;
  begin perform public.remove_community_member(pub, plain, false); raise exception 'portador removeu membro sem permissao';
  exception when insufficient_privilege then null; end;
  begin perform public.unban_community_member(pub, plain); raise exception 'portador desbaniu sem permissao';
  exception when insufficient_privilege then null; end;
  select count(*) into n from public.list_community_bans(pub);
  if n <> 0 then raise exception 'portador viu banidos sem permissao'; end if;
  begin insert into public.community_posts(community_id, author_id, body, title, status, channel_id) values (pub, holder, 'no so leitura', 'x', 'published', avisos); raise exception 'portador publicou em canal so leitura sem permissao';
  exception when insufficient_privilege then null; end;
  -- Escalada: nao cria cargo, nao da cargo, nao promove, nao muda cargo.
  begin perform public.create_community_role(pub, 'Escalada', array['manage_members']); raise exception 'portador criou cargo';
  exception when insufficient_privilege then null; end;
  begin perform public.assign_community_role(pub, holder, r_all); raise exception 'portador se deu cargo maior';
  exception when insufficient_privilege then null; end;
  begin perform public.update_community_role(r_chan, 'Canais', array['manage_members']); raise exception 'portador editou o proprio cargo';
  exception when insufficient_privilege then null; end;
  begin perform public.delete_community_role(r_chan); raise exception 'portador excluiu cargo';
  exception when insufficient_privilege then null; end;
  begin perform public.set_community_member_role(pub, holder, 'moderator'); raise exception 'portador se promoveu';
  exception when insufficient_privilege then null; end;
  -- Direto na tabela: nada.
  begin perform 1 from public.community_roles limit 1; raise exception 'leu community_roles direto';
  exception when insufficient_privilege then null; end;
  begin insert into public.community_member_roles(community_id, user_id, role_id) values (pub, holder, r_all); raise exception 'gravou atribuicao direto';
  exception when insufficient_privilege then null; end;
  -- Sem política de UPDATE em community_members, a RLS não deixa o UPDATE alterar nada (sem erro): o papel segue 'member'.
  update public.community_members set role = 'moderator' where user_id = holder;
  reset role;
  if (select role from public.community_members where community_id = pub and user_id = holder) <> 'member' then raise exception 'portador se promoveu direto'; end if;
  set local role authenticated;

  -- Troca de cargo: o dono dá "Ajudante" e o portador passa a poder tudo do cargo (fixar, apagar, regras, remover, post_read_only).
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.assign_community_role(pub, holder, r_all);
  perform set_config('request.jwt.claims', json_build_object('sub', holder, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', holder::text, true);
  perform public.save_community_rules(pub, '[{"title":"Regra do ajudante"}]'::jsonb);
  perform public.pin_community_post(post_plain, true);
  insert into public.community_posts(community_id, author_id, body, title, status, channel_id) values (pub, holder, 'ajudante no so leitura', 'x', 'published', avisos);
  perform public.delete_community_comment(comment_id);
  perform public.remove_community_member(pub, plain, true);
  select count(*) into n from public.list_community_bans(pub);
  if n <> 1 then raise exception 'ajudante deveria ver 1 banido'; end if;
  perform public.unban_community_member(pub, plain);
  -- Ser removido tirou a pessoa da comunidade; ela entra de novo para os próximos passos.
  reset role;
  insert into public.community_members(community_id, user_id, role) values (pub, plain, 'member');
  set local role authenticated;
  -- O Ajudante ainda nao pode dar cargo, promover nem remover moderador ou dono.
  begin perform public.assign_community_role(pub, plain, r_all); raise exception 'ajudante deu cargo';
  exception when insufficient_privilege then null; end;
  begin perform public.remove_community_member(pub, mod_u, false); raise exception 'ajudante removeu moderador';
  exception when insufficient_privilege then null; end;
  begin perform public.remove_community_member(pub, owner_u, false); raise exception 'ajudante removeu o dono';
  exception when invalid_parameter_value then null; end;
  -- Apagar publicação de outra pessoa pela política de DELETE.
  delete from public.community_posts where id = post_plain;
  if exists (select 1 from public.community_posts where id = post_plain) then raise exception 'ajudante nao apagou pela politica'; end if;

  -- Moderador continua podendo tudo sem cargo, e a promoção tira o cargo que a pessoa tinha.
  perform set_config('request.jwt.claims', json_build_object('sub', mod_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mod_u::text, true);
  if cardinality(public.my_community_permissions(pub)) <> 5 then raise exception 'moderador deveria ter 5 permissoes'; end if;
  perform public.create_community_channel(pub, 'Do moderador', false);
  begin perform public.create_community_role(pub, 'Moderador cria', '{}'); raise exception 'moderador criou cargo';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  perform public.set_community_member_role(pub, holder, 'moderator');
  select count(*) into n from public.list_community_members(pub, 50) where user_id = holder and role_id is not null;
  if n <> 0 then raise exception 'promocao nao limpou o cargo'; end if;
  perform public.set_community_member_role(pub, holder, 'member');
  select count(*) into n from public.list_community_members(pub, 50) where user_id = holder and role_id is not null;
  if n <> 0 then raise exception 'cargo voltou sozinho'; end if;

  -- Quem nao é da comunidade nao lê cargos nem permissoes; visitante sem login também nao.
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', plain, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', plain::text, true);
  set local role authenticated;
  select count(*) into n from public.list_community_roles(pub);
  if n <> 3 then raise exception 'membro comum deveria ver os 3 cargos, veio %', n; end if;
  reset role;
  delete from public.community_members where community_id = pub and user_id = plain;
  set local role authenticated;
  select count(*) into n from public.list_community_roles(pub);
  if n <> 0 then raise exception 'quem saiu viu os cargos'; end if;
  if cardinality(public.my_community_permissions(pub)) <> 0 then raise exception 'quem saiu tem permissoes'; end if;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  begin perform public.list_community_roles(pub); raise exception 'anonimo listou cargos';
  exception when insufficient_privilege then null; end;
  begin perform public.create_community_role(pub, 'Anonimo', '{}'); raise exception 'anonimo criou cargo';
  exception when insufficient_privilege then null; end;

  -- Conta suspensa perde o cargo na prática; ser removido leva a atribuição junto; excluir cargo tira de quem tinha; limite de 10.
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  perform public.assign_community_role(pub, holder, r_chan);
  reset role;
  update public.users set status = 'suspended' where id = holder;
  perform set_config('request.jwt.claims', json_build_object('sub', holder, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', holder::text, true);
  set local role authenticated;
  if private.community_can(pub, holder, 'manage_channels') then raise exception 'conta suspensa manteve a permissao'; end if;
  reset role;
  update public.users set status = 'active' where id = holder;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  perform public.delete_community_role(r_chan);
  select count(*) into n from public.list_community_members(pub, 50) where user_id = holder and role_id is not null;
  if n <> 0 then raise exception 'excluir o cargo nao tirou de quem tinha'; end if;
  if not exists (select 1 from public.list_community_members(pub, 50) where user_id = holder) then raise exception 'excluir o cargo removeu a pessoa'; end if;
  perform public.assign_community_role(pub, holder, r_all);
  perform public.remove_community_member(pub, holder, false);
  reset role;
  if exists (select 1 from public.community_member_roles where community_id = pub and user_id = holder) then raise exception 'remover o membro nao limpou o cargo'; end if;
  set local role authenticated;
  for n in 3..10 loop perform public.create_community_role(pub, 'Cargo ' || n, '{}'); end loop;
  begin perform public.create_community_role(pub, 'Cargo 11', '{}'); raise exception 'passou de 10 cargos';
  exception when program_limit_exceeded then null; end;

  -- Excluir a comunidade leva cargos e atribuicoes juntos.
  perform public.delete_community(pub);
  reset role;
  if exists (select 1 from public.community_roles where community_id = pub) or exists (select 1 from public.community_member_roles where community_id = pub) then
    raise exception 'cargos ou atribuicoes ficaram orfaos'; end if;
end
$t$;
rollback;
