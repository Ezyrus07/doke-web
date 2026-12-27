-- Perguntas do produto: quem pode perguntar, ver, responder e apagar. Termina em rollback.
begin;
do $$
declare v_seller uuid; v_buyer uuid; v_other uuid; v_product uuid; v_question uuid; n int;
begin
  select u.id into v_seller from public.users u join public.professional_profiles pp on pp.user_id = u.id
   where u.status = 'active' and pp.setup_status = 'active' and u.role <> 'admin' limit 1;
  select u.id into v_buyer from public.users u where u.id <> v_seller and u.status = 'active' limit 1;
  select u.id into v_other from public.users u where u.id not in (v_seller, v_buyer) and u.status = 'active' limit 1;
  if v_other is null then raise exception 'faltam contas de teste'; end if;
  insert into public.products (seller_id, category_id, name, description, city, state, offers_delivery)
  values (v_seller, 'comidas', 'Bolo das perguntas', 'Produto usado só neste teste.', 'Salvador', 'BA', true) returning id into v_product;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  begin
    perform public.ask_product_question(v_product, 'Tem de chocolate?');
    raise exception 'perguntou em produto não aprovado';
  exception when insufficient_privilege then null; end;
  reset role;
  update public.products set review_status = 'approved' where id = v_product;
  set local role authenticated;

  v_question := public.ask_product_question(v_product, 'Tem de chocolate?');
  begin
    select count(*) into n from public.product_questions;
    raise exception 'leu a tabela direto';
  exception when insufficient_privilege then null; end;
  begin
    perform public.answer_product_question(v_question, 'Tem.');
    raise exception 'quem perguntou respondeu';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  select count(*) into n from public.list_product_questions(v_product);
  if n <> 0 then raise exception 'outra pessoa viu pergunta sem resposta'; end if;
  begin
    perform public.remove_product_question(v_question);
    raise exception 'outra pessoa apagou';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);
  begin
    perform public.ask_product_question(v_product, 'Pergunto a mim?');
    raise exception 'quem vende perguntou a si';
  exception when insufficient_privilege then null; end;
  perform public.answer_product_question(v_question, 'Tem, sim.');

  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  select count(*) into n from public.list_product_questions(v_product) where answer = 'Tem, sim.';
  if n <> 1 then raise exception 'resposta não ficou pública'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_buyer, 'role', 'authenticated')::text, true);
  begin
    perform public.remove_product_question(v_question);
    raise exception 'apagou pergunta já respondida';
  exception when insufficient_privilege then null; end;
  for n in 1..3 loop perform public.ask_product_question(v_product, 'Outra pergunta ' || n); end loop;
  begin
    perform public.ask_product_question(v_product, 'A quarta');
    raise exception 'passou do limite';
  exception when program_limit_exceeded then null; end;

  reset role;
  select count(*) into n from public.notifications where type = 'product_question' and user_id = v_seller
    and target_url = 'produto.html?id=' || v_product || '#perguntas';
  if n <> 4 then raise exception 'avisos a quem vende: %', n; end if;
  select count(*) into n from public.notifications where type = 'product_answer' and user_id = v_buyer
    and target_url = 'produto.html?id=' || v_product || '#perguntas';
  if n <> 1 then raise exception 'aviso da resposta: %', n; end if;
end $$;
rollback;
