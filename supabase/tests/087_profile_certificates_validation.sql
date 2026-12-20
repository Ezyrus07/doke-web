-- Certificados: sucesso, erro e quem não tem permissão. Termina em rollback (nada fica no banco).
begin;
do $t$
declare pro uuid; other uuid; c uuid := gen_random_uuid(); blocked boolean; n int;
begin
  select p.user_id into pro from public.professional_profiles p join public.users u on u.id = p.user_id
   where u.status = 'active' and p.setup_status = 'active' and p.verification_status = 'verified' order by p.user_id limit 1;
  select u.id into other from public.users u where u.status = 'active' and u.id <> pro order by u.id limit 1;
  if pro is null or other is null then raise exception 'faltam contas para o teste'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', pro, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pro::text, true);
  set local role authenticated;
  blocked := false;
  begin insert into public.professional_certificates (id, professional_id, title, issuer, year) values (c, pro, 'NR-10', 'Senai', 2024);
  exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'aceitou certificado sem foto'; end if;
  insert into storage.objects (bucket_id, name) values ('professional-certificates', pro::text || '/' || c::text);
  insert into public.professional_certificates (id, professional_id, title, issuer, year) values (c, pro, 'NR-10', 'Senai', 2024);
  blocked := false;
  begin insert into public.professional_certificates (professional_id, title, issuer, year) values (pro, '  ', 'x', 2024);
  exception when check_violation or insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'aceitou titulo vazio'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', other, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', other::text, true);
  blocked := false;
  begin insert into storage.objects (bucket_id, name) values ('professional-certificates', pro::text || '/' || gen_random_uuid()::text);
  exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'enviou foto na pasta de outro'; end if;
  delete from public.professional_certificates where id = c;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'outra conta apagou'; end if;

  reset role;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  if not exists (select 1 from public.professional_certificates x where x.id = c) then raise exception 'visitante nao ve'; end if;
  blocked := false;
  begin delete from public.professional_certificates where id = c; exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'visitante apagou'; end if;

  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', pro, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pro::text, true);
  set local role authenticated;
  delete from public.professional_certificates where id = c;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'dono nao apagou'; end if;
  reset role;
end $t$;
rollback;
select 'ok' as resultado;
