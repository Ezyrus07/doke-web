-- Foto e vídeo de produto: só quem vende, só de produto próprio aprovado; some junto com o produto. Tudo é desfeito.
begin;

create temporary table post_ids (seller uuid, renter uuid, stranger uuid, product uuid, pending uuid, rental uuid);
grant select on post_ids to anon, authenticated;

do $$
declare
  v post_ids := row(gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid());
  v_id uuid;
begin
  foreach v_id in array array[v.seller, v.renter, v.stranger] loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, last_sign_in_at)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', 'post-' || replace(v_id::text, '-', '') || '@conta.invalid', 'x', '{}', '{"name":"Teste"}', now(), now(), now());
    perform private.materialize_auth_account(v_id);
  end loop;
  set local session_replication_role = replica;
  -- Vende sem ter o selo de verificado. Quem só aluga não tem perfil profissional.
  delete from public.professional_profiles where user_id in (v.seller, v.renter, v.stranger);
  insert into public.professional_profiles (user_id, setup_status, verification_status) values (v.seller, 'active', 'not_started');
  insert into public.products (id, seller_id, category_id, name, description, city, state, review_status)
  values (v.product, v.seller, 'comidas', 'Bolo de teste', 'Bolo caseiro para o teste.', 'Salvador', 'BA', 'approved'),
         (v.pending, v.seller, 'comidas', 'Torta de teste', 'Torta ainda em revisao.', 'Salvador', 'BA', 'pending');
  insert into public.products (id, seller_id, category_id, name, description, city, state, review_status, mode, rental_day_cents, rental_deposit_cents)
  values (v.rental, v.renter, 'comidas', 'Forma de bolo', 'Forma grande para alugar.', 'Salvador', 'BA', 'approved', 'rent', 500, 0);
  insert into post_ids select v.*;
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

-- Envia o arquivo para a pasta da pessoa e devolve o comando que publica.
create function pg_temp.upload(p_user uuid, p_post uuid) returns void language sql as
$$ insert into storage.objects (bucket_id, name) values ('professional-portfolio', p_user::text || '/' || p_post::text); $$;

create function pg_temp.publish(p_user uuid, p_post uuid, p_product uuid) returns text language sql as
$$ select format('insert into public.professional_portfolio_posts (id, professional_id, description, product_id) values (%L, %L, ''Teste'', %L)', p_post, p_user, p_product); $$;

create function pg_temp.seen(p_post uuid) returns int language sql as
$$ select count(*)::int from public.professional_portfolio_posts where id = p_post; $$;

set local role authenticated;
do $$
declare
  v post_ids;
  v_post uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_rent uuid := gen_random_uuid();
begin
  select * into v from post_ids;

  perform pg_temp.as_user(v.seller);
  perform pg_temp.fails(pg_temp.publish(v.seller, v_post, v.product), 'row-level security');  -- sem arquivo
  perform pg_temp.upload(v.seller, v_post);
  perform pg_temp.fails(pg_temp.publish(v.seller, v_post, v.pending), 'row-level security');  -- em revisão
  perform pg_temp.fails(pg_temp.publish(v.seller, v_post, v.rental), 'row-level security');   -- de outra pessoa
  perform pg_temp.fails(pg_temp.publish(v.seller, v_post, null), 'row-level security');       -- serviço exige verificado
  execute pg_temp.publish(v.seller, v_post, v.product);

  -- Sem produto aprovado, nem o arquivo entra. Em nome de outra pessoa também não publica.
  perform pg_temp.as_user(v.stranger);
  perform pg_temp.fails(format('select pg_temp.upload(%L, %L)', v.stranger, v_other), 'row-level security');
  perform pg_temp.fails(pg_temp.publish(v.seller, v_post, v.product), 'row-level security');

  -- Quem só aluga, sem perfil profissional, também publica o item dele.
  perform pg_temp.as_user(v.renter);
  perform pg_temp.upload(v.renter, v_rent);
  execute pg_temp.publish(v.renter, v_rent, v.rental);

  perform pg_temp.as_user(v.stranger);
  if pg_temp.seen(v_post) <> 1 or pg_temp.seen(v_rent) <> 1 then raise exception 'publicacao de produto invisivel'; end if;
  insert into public.professional_portfolio_reports (post_id, reason) values (v_post, 'Não é o produto');
  reset role;
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  if pg_temp.seen(v_rent) <> 1 then raise exception 'visitante nao ve a publicacao do item'; end if;
  reset role;
  set local role authenticated;
  perform pg_temp.as_user(v.stranger);

  -- Produto pausado: a publicação e o arquivo somem para os outros; o dono continua vendo.
  reset role;
  set local session_replication_role = replica;
  update public.products set paused = true where id = v.product;
  set local session_replication_role = origin;
  set local role authenticated;
  if pg_temp.seen(v_post) <> 0 then raise exception 'produto pausado continua publicado'; end if;
  if exists (select 1 from storage.objects where name = v.seller::text || '/' || v_post::text) then
    raise exception 'arquivo de produto pausado continua publico'; end if;
  perform pg_temp.as_user(v.seller);
  if pg_temp.seen(v_post) <> 1 then raise exception 'dono perdeu a propria publicacao'; end if;

  -- A equipe continua vendo, para julgar a denúncia.
  reset role;
  update public.users set role = 'moderator' where id = v.stranger;
  set local role authenticated;
  perform pg_temp.as_user(v.stranger);
  if pg_temp.seen(v_post) <> 1 then raise exception 'moderador nao ve a publicacao denunciada'; end if;

  -- Ocultada pela equipe, apagar o produto não leva junto a publicação nem a denúncia.
  perform public.resolve_portfolio_report(v_post, true);
  reset role;
  delete from public.products where id = v.product;
  if (select count(*) from public.professional_portfolio_posts where id = v_post and hidden_at is not null) <> 1 then
    raise exception 'publicacao ocultada sumiu com o produto'; end if;
  if (select count(*) from public.professional_portfolio_reports where post_id = v_post) <> 1 then
    raise exception 'denuncia sumiu com o produto'; end if;
  -- A que não foi ocultada vai embora junto com o item.
  delete from public.products where id = v.rental;
  if exists (select 1 from public.professional_portfolio_posts where id = v_rent) then
    raise exception 'publicacao ficou sem produto'; end if;
  set local role authenticated;
end;
$$;

set local role anon;
do $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  if exists (select 1 from public.professional_portfolio_posts p, post_ids v where p.professional_id in (v.seller, v.renter)) then
    raise exception 'visitante ve publicacao ocultada ou apagada'; end if;
end;
$$;

rollback;
select 'PASS 169 publicacoes de produto' as resultado;
