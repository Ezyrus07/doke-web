-- Só a pessoa que excluiu a conta lista os próprios arquivos. Tudo é desfeito no fim.
begin;

create temporary table file_ids (me uuid, other uuid);
grant select on file_ids to authenticated;

do $$
declare
  v_ids uuid[] := array[gen_random_uuid(), gen_random_uuid()];
  v_id uuid;
begin
  foreach v_id in array v_ids loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, last_sign_in_at)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', 'files-' || replace(v_id::text, '-', '') || '@conta.invalid', 'x', '{}', '{"name":"Teste"}', now(), now(), now());
    perform private.materialize_auth_account(v_id);
    insert into storage.objects (bucket_id, name) values
      ('profile-media', v_id || '/avatar.png'),
      ('professional-verification-media', 'locked/' || v_id || '/x/doc.png'),
      ('transaction-attachments', v_id || '/anexo.png');
  end loop;
  insert into file_ids values (v_ids[1], v_ids[2]);
  perform set_config('request.jwt.claims', json_build_object('sub', v_ids[1], 'role', 'authenticated')::text, true);
end;
$$;

set local role authenticated;
do $$ begin
  assert not exists (select 1 from public.list_closed_account_files()), 'conta ativa listou arquivos';
  perform public.delete_my_account('excluir minha conta');
  assert (select count(*) from public.list_closed_account_files()) = 2, 'lista errada';
  assert not exists (select 1 from public.list_closed_account_files() where path not like '%' || (select me from file_ids) || '%'), 'listou arquivo de outra pessoa';
  assert private.is_closed_account_file('profile-media', (select me from file_ids) || '/a.png'), 'nao pode apagar o proprio';
  assert not private.is_closed_account_file('profile-media', (select other from file_ids) || '/a.png'), 'pode apagar de outra pessoa';
  perform set_config('request.jwt.claims', json_build_object('sub', (select other from file_ids), 'role', 'authenticated')::text, true);
  assert not exists (select 1 from public.list_closed_account_files()), 'outra pessoa listou';
end $$;
reset role;

set local role anon;
do $$ begin
  begin
    perform public.list_closed_account_files();
    assert false, 'visitante chamou a lista';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

rollback;
