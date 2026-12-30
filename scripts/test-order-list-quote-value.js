'use strict';
// O valor da proposta vem do servidor: a lista envia o orçamento e a tela o mostra.
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const service = require('../backend/modules/orders/orders-service');

const rows = [{ id: 'o1', professional_id: 'p1', status: 'quoted', metadata: { budget: 'A definir' } }, { id: 'o2', status: 'requested', metadata: {} }];
const budgets = [{ id: 'b1', order_id: 'o1', professional_id: 'p1', amount_cents: 28000, status: 'sent' }, { id: 'b0', order_id: 'o1', professional_id: 'p1', amount_cents: 100, status: 'superseded' }];
const fake = (budgetError) => ({ from(name) {
  // Ninguém removeu pedido da lista neste cenário.
  const table = name === 'order_list_removals' ? 'none' : name;
  if (table === 'none') { const empty = { select: () => empty, eq: () => empty, then: (ok, no) => Promise.resolve({ data: [] }).then(ok, no) }; return empty; }
  const result = table === 'orders' ? { data: rows } : budgetError ? { error: new Error('recusado') } : { data: budgets };
  const query = { select: () => query, eq: () => query, in: () => query, order: () => query, limit: () => query, then: (ok, no) => Promise.resolve(result).then(ok, no) };
  return query;
} });

function frontend() {
  const sandbox = { console, Date, Math, Promise, Object, Array, String, Number, Boolean, RegExp, JSON, Map, Set, Intl, setTimeout, clearTimeout,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, document: { documentElement: { setAttribute() {} }, addEventListener() {} }, Doke: {} };
  sandbox.window = sandbox;
  vm.runInNewContext(fs.readFileSync('assets/js/repositories/orders-repository.js', 'utf8'), sandbox);
  return sandbox.Doke.repositories.orders.normalize;
}

(async () => {
  const actor = { id: 'u1', role: 'client' };
  const list = await service.listOrders({ supabase: fake(), query: {} }, actor);
  assert.strictEqual(list.orders[0].amountCents, 28000);
  assert.strictEqual(list.orders[1].budget, null);
  const failed = await service.listOrders({ supabase: fake(true), query: {} }, actor);
  assert.strictEqual(failed.orders.length, 2, 'sem o orçamento a lista continua');

  const normalize = frontend();
  assert.match(normalize(list.orders[0]).budget, /R\$\s280,00$/);
  assert.match(normalize(list.orders[0]).detailBudget, /R\$\s280,00$/);
  assert.strictEqual(normalize(list.orders[1]).budget, 'A definir');
  // "O que fazer" mostra o que o cliente escreveu, também nos pedidos gravados com a frase fixa de antes.
  const told = 'Trocar o chuveiro, que parou de esquentar.';
  const saved = normalize({ id: 'o3', status: 'requested', description: told, scope: 'Definido pela descrição e pelas respostas do cliente' });
  assert.strictEqual(saved.scope, '', 'a frase fixa não é o escopo');
  assert.strictEqual(saved.details, told);
  assert.strictEqual(normalize({ id: 'o4', status: 'requested', details: told, scope: 'Troca com material' }).scope, 'Troca com material', 'escopo de verdade continua');
  console.log('PASS order list quote value');
})().catch((error) => { console.error(error); process.exit(1); });
