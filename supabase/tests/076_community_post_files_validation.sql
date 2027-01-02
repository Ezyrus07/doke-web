-- PDF e áudio: sucesso, erro e quem não é membro. Termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; out_u uuid; com uuid; base text; pdf text; snd text; r record; blocked boolean;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into out_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  if out_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.communities where owner_id = owner_u;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  com := public.create_community('Arquivos', null, 'private', 'dicas', null, null);
  reset role;
  base := com::text || '/' || owner_u::text || '/00000000-0000-4000-8000-0000000000';
  pdf := base || '76'; snd := base || '77';
  insert into storage.objects (bucket_id, name, metadata) values
    ('community-post-files', pdf, '{"mimetype": "application/pdf"}'), ('community-post-files', snd, '{"mimetype": "audio/webm"}');
  set local role authenticated;

  insert into public.community_posts (community_id, author_id, body, status, file_path, file_name, file_kind)
    values (com, owner_u, '', 'published', pdf, 'orcamento.pdf', 'pdf');
  select * into r from public.list_community_posts(com) p;
  if r.file_kind is distinct from 'pdf' or r.file_name is distinct from 'orcamento.pdf' then raise exception 'anexo nao voltou'; end if;

  blocked := false;
  begin insert into public.community_posts (community_id, author_id, body, status, file_path, file_name, file_kind)
    values (com, owner_u, '', 'published', snd, 'a.pdf', 'pdf');
  exception when invalid_parameter_value then blocked := true; end;
  if not blocked then raise exception 'aceitou audio como pdf'; end if;

  blocked := false;
  begin insert into public.community_posts (community_id, author_id, body, status, file_path, file_name, file_kind, poll_options)
    values (com, owner_u, 'x', 'published', pdf, 'a.pdf', 'pdf', array['a', 'b']);
  exception when check_violation then blocked := true; end;
  if not blocked then raise exception 'aceitou anexo com enquete'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  blocked := false;
  begin insert into public.community_posts (community_id, author_id, body, status, file_path, file_name, file_kind)
    values (com, out_u, '', 'published', pdf, 'a.pdf', 'pdf');
  exception when others then blocked := true; end;
  if not blocked then raise exception 'quem nao e membro publicou'; end if;
  if exists (select 1 from storage.objects where bucket_id = 'community-post-files' and name = pdf) then raise exception 'quem nao e membro leu o arquivo'; end if;
  reset role;
end $t$;
rollback;
