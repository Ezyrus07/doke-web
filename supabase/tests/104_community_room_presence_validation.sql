-- O canal da sala só abre para quem é membro. Desfaz tudo.
begin;

do $test$
declare
  owner_id uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  community uuid := gen_random_uuid();
  topic text;
begin
  insert into auth.users(id, email, created_at, updated_at) values
    (owner_id, owner_id || '@example.invalid', now(), now()),
    (outsider, outsider || '@example.invalid', now(), now());
  insert into public.users(id, email, role, status) values
    (owner_id, owner_id || '@example.invalid', 'client', 'active'),
    (outsider, outsider || '@example.invalid', 'client', 'active')
  on conflict (id) do update set status = excluded.status;
  insert into public.communities(id, owner_id, name, slug) values (community, owner_id, 'Sala de teste', 'sala-' || community);
  insert into public.community_members(community_id, user_id, role) values (community, owner_id, 'owner')
  on conflict do nothing;
  topic := 'doke:community:' || community || ':ephemeral';
  perform set_config('realtime.topic', topic, true);

  perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if not public.can_access_community_ephemeral_topic(topic) then raise exception 'membro sem acesso'; end if;
  if public.can_access_community_ephemeral_topic('doke:conversation:' || community || ':ephemeral') then raise exception 'aceitou outro tipo de canal'; end if;
  insert into realtime.messages(topic, extension) values (topic, 'presence');
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', outsider, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if public.can_access_community_ephemeral_topic(topic) then raise exception 'pessoa de fora entrou'; end if;
  begin
    insert into realtime.messages(topic, extension) values (topic, 'presence');
    raise exception 'pessoa de fora gravou no canal';
  exception when insufficient_privilege then null;
  end;
  reset role;

  if has_function_privilege('anon', 'public.can_access_community_ephemeral_topic(text)', 'execute') then
    raise exception 'visitante executa a funcao';
  end if;
end;
$test$;

rollback;
