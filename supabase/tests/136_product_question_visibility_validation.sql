-- Executar em banco descartável com contas sintéticas. A transação é revertida.
begin;

do $$
declare
  v_seller uuid;
  v_buyer uuid;
  v_other uuid;
  v_product uuid;
  v_answered uuid;
  v_pending uuid;
begin
  select u.id into v_seller from public.users u
   where u.role <> 'admin' and public.can_sell_products(u.id) order by u.id limit 1;
  select id into v_buyer from public.users
   where id <> v_seller and status = 'active' and role <> 'admin' order by id limit 1;
  select id into v_other from public.users
   where id not in (v_seller, v_buyer) and status = 'active' and role <> 'admin' order by id limit 1;
  if v_other is null then raise exception 'faltam contas sintéticas para perguntas'; end if;

  insert into public.products (seller_id, category_id, name, description, city, state, offers_delivery, review_status)
  values (v_seller, 'comidas', 'Bolo da visibilidade', 'Produto da fixture de perguntas.', 'Salvador', 'BA', true, 'approved')
  returning id into v_product;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  v_answered := public.ask_product_question(v_product, 'Tem de chocolate?');
  v_pending := public.ask_product_question(v_product, 'Tem de morango?');
  if not exists (select 1 from public.list_product_questions(v_product) where id = v_pending and mine) then
    raise exception 'autor não viu a própria pergunta pendente';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  perform public.answer_product_question(v_answered, 'Tem, sim.');

  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  if (select count(*) from public.list_product_questions(v_product)) <> 1
     or not exists (select 1 from public.list_product_questions(v_product) where id = v_answered and answer = 'Tem, sim.') then
    raise exception 'visitante deve ver apenas a resposta do produto público';
  end if;
  begin
    perform public.ask_product_question(v_product, 'Pergunta sem sessão');
    raise exception 'visitante conseguiu criar pergunta';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.product_questions;
    raise exception 'visitante leu a tabela diretamente';
  exception when insufficient_privilege then null; end;

  reset role;
  update public.professional_profiles set setup_status = 'suspended' where user_id = v_seller;
  if public.can_sell_products(v_seller) then raise exception 'fixture não suspendeu a elegibilidade'; end if;

  set local role anon;
  if exists (select 1 from public.products where id = v_product)
     or exists (select 1 from public.list_product_questions(v_product)) then
    raise exception 'visitante viu anúncio ou perguntas de profissional suspenso';
  end if;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  if exists (select 1 from public.list_product_questions(v_product)) then
    raise exception 'conta de terceiro viu perguntas de profissional suspenso';
  end if;
  begin
    perform public.ask_product_question(v_product, 'Tentativa fora do catálogo');
    raise exception 'conta criou pergunta em anúncio indisponível';
  exception when insufficient_privilege then
    if sqlerrm <> 'DOKE_QUESTION_NOT_ALLOWED' then raise; end if;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  if (select count(*) from public.list_product_questions(v_product)) <> 2 then
    raise exception 'titular perdeu acesso ao próprio histórico de perguntas';
  end if;
  reset role;
end $$;

rollback;
