-- Anexos de chamado: sucesso, erro e quem não tem permissão. Termina em rollback (nada fica no banco).
begin;
do $t$
declare owner_u uuid; out_u uuid; staff_u uuid; t uuid; j jsonb; blocked boolean; i int;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into out_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') and u.id <> owner_u order by u.id limit 1;
  select u.id into staff_u from public.users u where u.status = 'active' and u.role in ('admin', 'moderator', 'support') order by u.id limit 1;
  if out_u is null or staff_u is null then raise exception 'faltam contas para o teste'; end if;
  delete from public.support_tickets where user_id in (owner_u, out_u);

  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  t := public.open_support_ticket('account', ' Assunto ', 'Descrição');
  j := public.get_support_ticket(t);
  if j->>'subject' <> 'Assunto' or j->>'status' <> 'open' or jsonb_array_length(j->'messages') <> 1 then raise exception 'chamado errado'; end if;
  if (select count(*) from public.list_my_support_tickets()) <> 1 then raise exception 'lista errada'; end if;

  -- A imagem precisa existir e estar na pasta deste chamado.
  blocked := false;
  begin perform public.reply_support_ticket(t, '', t::text || '/' || owner_u::text || '/' || gen_random_uuid()::text);
  exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'aceitou imagem que nao existe'; end if;
  -- Envio do arquivo passando pela política de upload.
  insert into storage.objects (bucket_id, name, owner_id) values ('support-attachments', t::text || '/' || owner_u::text || '/00000000-0000-4000-8000-000000000001', owner_u::text);
  perform public.reply_support_ticket(t, '', t::text || '/' || owner_u::text || '/00000000-0000-4000-8000-000000000001');
  j := public.get_support_ticket(t);
  if jsonb_array_length(j->'messages') <> 2 or j->'messages'->1->>'image_path' is null then raise exception 'anexo sumiu'; end if;
  blocked := false;
  begin perform public.reply_support_ticket(t, ''); exception when check_violation then blocked := true; end;
  if not blocked then raise exception 'aceitou mensagem vazia'; end if;
  if (select count(*) from storage.objects where bucket_id = 'support-attachments') <> 1 then raise exception 'dono nao ve o anexo'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', out_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', out_u::text, true);
  if (select count(*) from storage.objects where bucket_id = 'support-attachments') <> 0 then raise exception 'anexo vazou'; end if;
  blocked := false;
  begin insert into storage.objects (bucket_id, name, owner_id) values ('support-attachments', t::text || '/' || out_u::text || '/00000000-0000-4000-8000-000000000002', out_u::text);
  exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'outra pessoa enviou arquivo'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', staff_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', staff_u::text, true);
  if (select count(*) from storage.objects where bucket_id = 'support-attachments') <> 1 then raise exception 'equipe nao ve o anexo'; end if;
end $t$;
rollback;

-- Chamado encerrado não recebe arquivo, nem do dono nem da equipe.
begin;
do $t$
declare owner_u uuid; staff_u uuid; t uuid; blocked boolean; who uuid;
begin
  select u.id into owner_u from public.users u where u.status = 'active' and u.role in ('client', 'professional') order by u.id limit 1;
  select u.id into staff_u from public.users u where u.status = 'active' and u.role in ('admin', 'moderator', 'support') order by u.id limit 1;
  delete from public.support_tickets where user_id = owner_u;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', owner_u::text, true);
  set local role authenticated;
  t := public.open_support_ticket('account', 'Assunto', 'Descrição');
  perform set_config('request.jwt.claims', json_build_object('sub', staff_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', staff_u::text, true);
  perform public.close_support_ticket(t);
  foreach who in array array[staff_u, owner_u] loop
    perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', who::text, true);
    blocked := false;
    begin insert into storage.objects (bucket_id, name, owner_id) values ('support-attachments', t::text || '/' || who::text || '/00000000-0000-4000-8000-000000000004', who::text);
    exception when insufficient_privilege then blocked := true; end;
    if not blocked then raise exception 'enviou em chamado encerrado'; end if;
  end loop;
end $t$;
rollback;
