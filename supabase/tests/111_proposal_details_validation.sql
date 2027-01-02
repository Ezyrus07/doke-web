-- Itens da proposta: válido é separado e reescrito; inválido é recusado; texto comum passa.
begin;
do $$
declare
  o record;
  b public.budgets;
  bad text;
begin
  select id, professional_id into o from public.orders where professional_id is not null
    and not exists (select 1 from private.order_proposal_approvals a where a.order_id = orders.id) limit 1;
  if not found then raise exception 'sem pedido para o teste'; end if;

  insert into public.budgets (order_id, professional_id, amount_cents, description)
  values (o.id, o.professional_id, 1000, '{"v":1,"resumo":"Proposta enviada: R$ 10,00 (À vista).","inclui":"Troca\ndo sifão","material":"cliente","prazo":1,"nao_inclui":""}')
  returning * into b;
  if b.description <> E'Proposta enviada: R$ 10,00 (À vista).\nInclui: Troca do sifão\nMaterial: por conta do cliente\nPrazo: 1 dia'
    or b.details <> '{"included":"Troca do sifão","material":"cliente","days":1}'::jsonb then
    raise exception 'formato inesperado: % / %', b.description, b.details;
  end if;

  foreach bad in array array[
    '{"v":1,"resumo":"x","inclui":"","material":"incluso","prazo":2}',
    '{"v":1,"resumo":"x","inclui":"abc","material":"talvez","prazo":2}',
    '{"v":1,"resumo":"x","inclui":"abc","material":"incluso","prazo":0}',
    '{"v":1,"resumo":"x","inclui":"abc","material":"incluso","prazo":"dois"}',
    '{"v":1,"resumo":"x","inclui":"abc"']
  loop
    begin
      insert into public.budgets (order_id, professional_id, amount_cents, description) values (o.id, o.professional_id, 1000, bad);
      raise exception 'aceitou: %', bad;
    exception when sqlstate '22023' then null;
    end;
  end loop;

  insert into public.budgets (order_id, professional_id, amount_cents, description, details)
  values (o.id, o.professional_id, 1000, 'Texto comum', '{"included":"forjado"}') returning * into b;
  if b.description <> 'Texto comum' or b.details is not null then raise exception 'texto comum alterado'; end if;
end $$;
rollback;
