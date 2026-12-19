-- Comunidades: criar só pela função, código de convite só do dono, privada invisível a quem não entrou,
-- publicar só quem é membro, visitante só vê as abertas.
-- Roda dentro de uma transação que termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; member_u uuid; stranger uuid; pub uuid; priv uuid; v_code text; n int; blocked int := 0; post_id uuid;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into member_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into stranger from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id not in (owner_u, member_u) order by u.id limit 1;
  if owner_u is null or member_u is null or stranger is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;

  -- dono
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;

  begin insert into public.communities(owner_id, name, slug) values (owner_u, 'Direta', 'direta-x');
  exception when insufficient_privilege then blocked := blocked + 1; end;
  begin perform public.create_community('ab', null, 'public', 'dicas', null, null);
  exception when sqlstate '22023' then blocked := blocked + 1; end;
  begin perform public.create_community('Nome valido', null, 'secreta', 'dicas', null, null);
  exception when sqlstate '22023' then blocked := blocked + 1; end;
  begin perform public.create_community('Nome valido', null, 'public', 'outra', null, null);
  exception when sqlstate '22023' then blocked := blocked + 1; end;
  if blocked <> 4 then raise exception 'criacao invalida aceita (%)', blocked; end if;

  pub := public.create_community('Reformas em Salvador', 'Troca de dicas', 'public', 'reforma', 'Salvador', 'BA');
  priv := public.create_community('Condomínio Azul', null, 'private', 'condominios', null, null);
  select i.code into v_code from public.community_invite_codes i where i.community_id = priv;
  if v_code is null or v_code !~ '^[A-HJ-NP-Z2-9]{10}$' then raise exception 'codigo de convite ausente ou fora do formato'; end if;
  select count(*) into n from public.list_communities(p_scope => 'mine');
  if n <> 2 then raise exception 'dono nao ve as proprias (%)', n; end if;
  if not exists (select 1 from public.list_communities(p_id => pub) where member_count = 1 and my_role = 'owner') then
    raise exception 'contagem ou papel do dono errado'; end if;
  for n in 1..3 loop perform public.create_community('Extra ' || n, null, 'public', 'dicas', null, null); end loop;
  begin perform public.create_community('Sexta demais', null, 'public', 'dicas', null, null);
    raise exception 'passou do limite de 5';
  exception when sqlstate '54000' then null; end;

  -- quem não entrou
  perform set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', stranger::text, true);
  select count(*) into n from public.list_communities(p_id => priv);
  if n <> 0 then raise exception 'privada aparece para quem nao entrou'; end if;
  select count(*) into n from public.communities where id = priv;
  if n <> 0 then raise exception 'privada legivel na tabela'; end if;
  select count(*) into n from public.community_invite_codes;
  if n <> 0 then raise exception 'codigos de convite legiveis por quem nao e dono'; end if;
  begin insert into public.community_members(community_id, user_id, role) values (priv, stranger, 'member');
    raise exception 'entrou na privada sem codigo';
  exception when insufficient_privilege then null; when others then if sqlerrm like 'entrou%' then raise; end if; end;
  begin perform public.join_community_by_code('AAAAAAAAAA'); raise exception 'codigo errado aceito';
  exception when sqlstate 'P0002' then null; end;
  begin insert into public.community_posts(community_id, author_id, body) values (pub, stranger, 'oi');
    raise exception 'publicou sem ser membro';
  exception when insufficient_privilege then null; when others then if sqlerrm like 'publicou%' then raise; end if; end;
  select count(*) into n from public.list_community_members(pub);
  if n <> 0 then raise exception 'lista de membros aberta a quem nao e membro'; end if;

  -- entrar na aberta e na privada (por código)
  insert into public.community_members(community_id, user_id, role) values (pub, stranger, 'member');
  begin insert into public.community_members(community_id, user_id, role) values (pub, stranger, 'owner');
  exception when others then null; end;
  if public.join_community_by_code(lower(v_code)) <> priv then raise exception 'codigo nao entrou na privada'; end if;
  perform public.join_community_by_code(v_code);  -- repetir não quebra
  if (select member_count from public.list_communities(p_id => priv)) <> 2 then raise exception 'contagem apos entrar'; end if;
  insert into public.community_posts(community_id, author_id, body) values (pub, stranger, 'Primeira publicação') returning id into post_id;
  begin insert into public.community_posts(community_id, author_id, body) values (pub, owner_u, 'em nome de outro');
    raise exception 'publicou em nome de outro';
  exception when insufficient_privilege or check_violation then null; when others then if sqlerrm like 'publicou%' then raise; end if; end;
  begin insert into public.community_posts(community_id, author_id, body) values (pub, stranger, '   ');
    raise exception 'texto vazio aceito';
  exception when check_violation then null; end;
  if (select count(*) from public.list_community_posts(pub)) <> 1 then raise exception 'feed errado'; end if;
  if (select count(*) from public.list_community_members(pub)) <> 2 then raise exception 'lista de membros errada'; end if;

  -- sair; o dono não sai
  delete from public.community_members where community_id = priv and user_id = stranger;
  if (select count(*) from public.list_communities(p_id => priv)) <> 0 then raise exception 'ainda ve a privada depois de sair'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  delete from public.community_members where community_id = pub and user_id = owner_u;
  if (select count(*) from public.community_members where community_id = pub and user_id = owner_u) <> 1 then
    raise exception 'dono conseguiu sair da propria comunidade'; end if;

  -- membro comum não apaga publicação de outro nem lê código
  perform set_config('request.jwt.claims', json_build_object('sub', member_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', member_u::text, true);
  insert into public.community_members(community_id, user_id, role) values (pub, member_u, 'member');
  delete from public.community_posts where id = post_id;
  if (select count(*) from public.community_posts where id = post_id) <> 1 then raise exception 'membro apagou publicacao alheia'; end if;
  if (select count(*) from public.community_invite_codes) <> 0 then raise exception 'membro leu codigo'; end if;
  reset role;

  -- visitante
  set local role anon;
  if (select count(*) from public.list_communities(p_id => priv)) <> 0 then raise exception 'visitante ve privada'; end if;
  if (select count(*) from public.list_communities(p_id => pub)) <> 1 then raise exception 'visitante nao ve a aberta'; end if;
  begin perform public.create_community('Visitante', null, 'public', 'dicas', null, null); raise exception 'visitante criou';
  exception when insufficient_privilege then null; end;
  begin perform public.join_community_by_code('AAAAAAAAAA'); raise exception 'visitante entrou por codigo';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.community_invite_codes; raise exception 'visitante leu codigos';
  exception when insufficient_privilege then null; end;
  reset role;
end $t$;
rollback;
