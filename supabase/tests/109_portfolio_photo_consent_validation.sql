-- Foto no portfólio: só o profissional pede, só o cliente responde, só publica com autorização. Tudo é desfeito.
begin;

create temporary table photo_ids (client uuid, pro uuid, stranger uuid, order_id uuid);
grant select on photo_ids to authenticated;

do $$
declare
  v_ids uuid[] := array[gen_random_uuid(), gen_random_uuid()];
  v_order uuid := gen_random_uuid();
  v_id uuid;
  v_pro uuid;
begin
  foreach v_id in array v_ids loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, last_sign_in_at)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', 'photo-' || replace(v_id::text, '-', '') || '@conta.invalid', 'x', '{}', '{"name":"Teste"}', now(), now(), now());
    perform private.materialize_auth_account(v_id);
  end loop;
  select user_id into v_pro from public.professional_profiles where setup_status = 'active' and verification_status = 'verified' limit 1;
  set local session_replication_role = replica;
  insert into public.orders (id, client_id, professional_id, title, status, service_id, service_version_id, service_snapshot, metadata)
  select v_order, v_ids[1], v_pro, 'Teste', 'completed', s.id, s.approved_version_id, '{}'::jsonb, '{}'::jsonb
  from public.services s where s.approved_version_id is not null limit 1;
  insert into public.order_completions (order_id, message_id, status, evidence_path)
  values (v_order, gen_random_uuid(), 'approved', v_order || '/foto.png');
  insert into storage.objects (bucket_id, name, metadata) values ('order-evidence-verified', v_order || '/foto.png', '{"eTag":"a"}');
  set local session_replication_role = origin;
  insert into photo_ids values (v_ids[1], v_pro, v_ids[2], v_order);
end;
$$;

create function pg_temp.as_user(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true); $$;

create function pg_temp.fails(p_sql text, p_message text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'deveria falhar: %', p_sql;
exception when others then
  if sqlerrm not like '%' || p_message || '%' then raise; end if;
end;
$$;

set local role authenticated;
do $$
declare
  v photo_ids;
  v_post uuid := gen_random_uuid();
  v_insert text;
  v_other uuid := gen_random_uuid();
begin
  select * into v from photo_ids;
  v_insert := format('insert into public.professional_portfolio_posts (id, professional_id, description, order_id) values (%L, %L, ''Teste'', %L)', v_post, v.pro, v.order_id);

  perform pg_temp.as_user(v.client);
  perform pg_temp.fails(format('select public.request_portfolio_photo(%L)', v.order_id), 'DOKE_PORTFOLIO_PHOTO_NOT_AVAILABLE');
  perform pg_temp.as_user(v.pro);
  perform public.request_portfolio_photo(v.order_id);
  perform pg_temp.fails(format('select public.answer_portfolio_photo(%L, true)', v.order_id), 'DOKE_PORTFOLIO_PHOTO_NOT_AVAILABLE');
  perform pg_temp.fails(v_insert, 'row-level security');
  perform pg_temp.fails(format('update public.portfolio_consents set status = ''allowed'' where order_id = %L', v.order_id), 'permission denied');
  perform pg_temp.as_user(v.stranger);
  assert not exists (select 1 from public.portfolio_consents where order_id = v.order_id), 'estranho viu o pedido de foto';
  perform pg_temp.as_user(v.client);
  perform public.answer_portfolio_photo(v.order_id, true);
  assert (select status = 'allowed' from public.portfolio_consents where order_id = v.order_id), 'nao autorizou';
  perform pg_temp.fails(format('select public.answer_portfolio_photo(%L, true)', v.order_id), 'DOKE_PORTFOLIO_PHOTO_NOT_AVAILABLE');

  -- O arquivo da publicação existe antes da linha, como no envio de verdade.
  perform pg_temp.as_user(v.pro);
  -- Outra foto não leva o selo.
  insert into storage.objects (bucket_id, name, metadata) values ('professional-portfolio', v.pro || '/' || v_other, '{"eTag":"b"}');
  perform pg_temp.fails(replace(v_insert, v_post::text, v_other::text), 'row-level security');
  insert into storage.objects (bucket_id, name, metadata) values ('professional-portfolio', v.pro || '/' || v_post, '{"eTag":"a"}');
  execute v_insert;
  perform pg_temp.fails(format('insert into storage.objects (bucket_id, name) values (''professional-portfolio'', %L)', v.pro || '/' || v_post || '-2'), 'row-level security');
  perform pg_temp.fails(format('update public.professional_portfolio_posts set withdrawn = false where id = %L', v_post), 'permission denied');

  -- Só o cliente retira; a publicação some e não volta.
  perform pg_temp.fails(format('select public.answer_portfolio_photo(%L, false)', v.order_id), 'DOKE_PORTFOLIO_PHOTO_NOT_AVAILABLE');
  perform pg_temp.as_user(v.client);
  perform public.answer_portfolio_photo(v.order_id, false);
  perform pg_temp.as_user(v.stranger);
  assert not exists (select 1 from public.professional_portfolio_posts where id = v_post), 'a foto retirada continua visivel';
  assert not exists (select 1 from storage.objects where bucket_id = 'professional-portfolio' and name = v.pro || '/' || v_post), 'o arquivo retirado continua visivel';
  perform pg_temp.as_user(v.pro);
  assert exists (select 1 from public.notifications where order_id = v.order_id and type = 'portfolio_photo_withdrawn'), 'profissional sem aviso';
  perform pg_temp.fails(v_insert, 'row-level security');
end;
$$;
reset role;

select 'ok' as resultado;
rollback;
