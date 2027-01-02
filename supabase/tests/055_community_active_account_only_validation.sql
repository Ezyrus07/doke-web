-- Conta não ativa não entra em comunidade pública nem publica ou edita; conta ativa continua podendo.
-- Roda numa transação que termina em rollback.
begin;
do $t$
declare owner_u uuid; user_u uuid; pub uuid; post_id uuid; n int;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into user_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  if user_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id in (owner_u, user_u);

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  pub := public.create_community('Conta ativa', null, 'public', 'dicas', null, null);

  -- Conta ativa entra e publica.
  perform set_config('request.jwt.claims', json_build_object('sub', user_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', user_u::text, true);
  insert into public.community_members(community_id, user_id, role) values (pub, user_u, 'member');
  insert into public.community_posts(community_id, author_id, body, title, status) values (pub, user_u, 'ativa publica', 'x', 'published') returning id into post_id;

  -- Suspensa, banida, excluída e pendente: não publica, não edita e não entra (a pessoa sai antes para testar a entrada).
  declare s text;
  begin
    foreach s in array array['suspended', 'banned', 'deleted', 'pending'] loop
      reset role;
      update public.users set status = s where id = user_u;
      set local role authenticated;
      begin
        insert into public.community_posts(community_id, author_id, body, title, status) values (pub, user_u, 'nao deveria', 'x', 'published');
        raise exception 'conta % publicou', s;
      exception when insufficient_privilege then null; end;
      begin
        update public.community_posts set body = 'editado por ' || s where id = post_id;
        raise exception 'conta % editou a publicacao', s;
      exception when insufficient_privilege then null; end;
      delete from public.community_members where community_id = pub and user_id = user_u;
      begin
        insert into public.community_members(community_id, user_id, role) values (pub, user_u, 'member');
        raise exception 'conta % entrou na comunidade', s;
      exception when insufficient_privilege then null; end;
      reset role;
      update public.users set status = 'active' where id = user_u;
      insert into public.community_members(community_id, user_id, role) values (pub, user_u, 'member');
      set local role authenticated;
    end loop;
  end;

  -- Voltando a ficar ativa, edita de novo.
  update public.community_posts set body = 'editado de novo' where id = post_id;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'conta ativa nao editou a propria publicacao'; end if;
end $t$;
rollback;
