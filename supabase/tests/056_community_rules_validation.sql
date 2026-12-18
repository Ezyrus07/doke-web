-- Regras da comunidade: dono e moderador gravam; membro, visitante e conta não ativa não; leitura segue a visibilidade; entradas inválidas são recusadas.
-- Roda numa transação que termina em rollback.
begin;
do $t$
declare owner_u uuid; mod_u uuid; user_u uuid; pub uuid; priv uuid; n int; v_title text;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into mod_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into user_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, mod_u) order by u.id limit 1;
  if user_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id in (owner_u, mod_u, user_u);

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Regras pública', null, 'public', 'dicas', null, null);
  priv := public.create_community('Regras privada', null, 'private', 'dicas', null, null);

  -- O dono grava duas regras e elas voltam na ordem, sem espaços sobrando.
  perform public.save_community_rules(pub, '[{"title":"  Respeito  ","body":" Sem ofensas. "},{"title":"Sem propaganda"}]'::jsonb);
  perform public.save_community_rules(priv, '[{"title":"Só membros leem"}]'::jsonb);
  select count(*) into n from public.list_community_rules(pub);
  if n <> 2 then raise exception 'esperava 2 regras, veio %', n; end if;
  select title into v_title from public.list_community_rules(pub) where sort_order = 1;
  if v_title <> 'Respeito' then raise exception 'titulo nao foi aparado: [%]', v_title; end if;
  if (select body from public.list_community_rules(pub) where sort_order = 2) is not null then raise exception 'corpo vazio deveria ser nulo'; end if;

  -- Gravar de novo troca a lista inteira.
  perform public.save_community_rules(pub, '[{"title":"Só esta fica"}]'::jsonb);
  select count(*) into n from public.list_community_rules(pub);
  if n <> 1 then raise exception 'a lista nao foi trocada, veio %', n; end if;

  -- Entradas inválidas: título curto, título que não é texto, corpo longo, mais de 15, não é lista; nada muda.
  begin perform public.save_community_rules(pub, '[{"title":"ab"}]'::jsonb); raise exception 'aceitou titulo curto';
  exception when invalid_parameter_value then null; end;
  begin perform public.save_community_rules(pub, '[{"title":123}]'::jsonb); raise exception 'aceitou titulo numerico';
  exception when invalid_parameter_value then null; end;
  begin perform public.save_community_rules(pub, ('[{"title":"Regra ok","body":"' || repeat('x', 501) || '"}]')::jsonb); raise exception 'aceitou corpo longo';
  exception when invalid_parameter_value then null; end;
  begin perform public.save_community_rules(pub, (select jsonb_agg(jsonb_build_object('title', 'Regra ' || g)) from generate_series(1, 16) g)); raise exception 'aceitou 16 regras';
  exception when invalid_parameter_value then null; end;
  begin perform public.save_community_rules(pub, '{"title":"nao e lista"}'::jsonb); raise exception 'aceitou objeto';
  exception when invalid_parameter_value then null; end;
  select count(*) into n from public.list_community_rules(pub);
  if n <> 1 then raise exception 'regra invalida mexeu na lista, veio %', n; end if;

  -- Nenhuma leitura ou escrita direta na tabela pela API.
  begin perform 1 from public.community_rules limit 1; raise exception 'leu a tabela direto';
  exception when insufficient_privilege then null; end;
  begin insert into public.community_rules(community_id, sort_order, title) values (pub, 5, 'direto'); raise exception 'gravou direto';
  exception when insufficient_privilege then null; end;

  -- Visitante qualquer: lê a pública, não lê a privada, não grava.
  perform set_config('request.jwt.claims', json_build_object('sub', user_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', user_u::text, true);
  select count(*) into n from public.list_community_rules(pub);
  if n <> 1 then raise exception 'visitante deveria ler a publica'; end if;
  select count(*) into n from public.list_community_rules(priv);
  if n <> 0 then raise exception 'visitante leu a privada'; end if;
  begin perform public.save_community_rules(pub, '[{"title":"Invasor"}]'::jsonb); raise exception 'visitante gravou';
  exception when insufficient_privilege then null; end;

  -- Membro comum: lê, não grava.
  reset role;
  insert into public.community_members(community_id, user_id, role) values (priv, user_u, 'member');
  set local role authenticated;
  select count(*) into n from public.list_community_rules(priv);
  if n <> 1 then raise exception 'membro deveria ler a privada'; end if;
  begin perform public.save_community_rules(priv, '[{"title":"Membro grava"}]'::jsonb); raise exception 'membro gravou';
  exception when insufficient_privilege then null; end;

  -- Moderador da comunidade: grava.
  reset role;
  insert into public.community_members(community_id, user_id, role) values (pub, mod_u, 'moderator');
  perform set_config('request.jwt.claims', json_build_object('sub', mod_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', mod_u::text, true);
  set local role authenticated;
  perform public.save_community_rules(pub, '[{"title":"Feita pelo moderador"}]'::jsonb);
  if (select title from public.list_community_rules(pub) limit 1) <> 'Feita pelo moderador' then raise exception 'moderador nao gravou'; end if;

  -- Dono com conta não ativa não grava; ao voltar a ativa, grava.
  reset role;
  update public.users set status = 'suspended' where id = owner_u;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  begin perform public.save_community_rules(pub, '[{"title":"Suspenso grava"}]'::jsonb); raise exception 'conta suspensa gravou';
  exception when insufficient_privilege then null; end;
  reset role;
  update public.users set status = 'active' where id = owner_u;
  set local role authenticated;
  perform public.save_community_rules(pub, '[]'::jsonb);
  select count(*) into n from public.list_community_rules(pub);
  if n <> 0 then raise exception 'lista vazia deveria apagar tudo'; end if;

  -- Sem login: lê a pública, não grava.
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  perform public.list_community_rules(pub);
  begin perform public.save_community_rules(pub, '[{"title":"Anonimo"}]'::jsonb); raise exception 'anonimo gravou';
  exception when insufficient_privilege then null; end;

  -- Excluir a comunidade leva as regras junto.
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  perform public.delete_community(priv);
  reset role;
  if exists (select 1 from public.community_rules where community_id = priv) then raise exception 'regras ficaram orfas'; end if;
end
$t$;
rollback;
