'use strict';
// "Aguardando você" só conta o que depende de quem está olhando.
const fs = require('fs'), vm = require('vm'), assert = require('node:assert/strict');
const source = fs.readFileSync('assets/js/pages/pedidos-local-orders.js', 'utf8').replace(/\r\n/g, '\n');
const block = source.slice(source.indexOf('function needsViewer'), source.indexOf('var PATH_STEPS'));
const needs = vm.runInNewContext(block + 'needsViewer');
const client = false, professional = true;

for (const status of ['pending', 'accepted', 'conversation']) {
  assert.equal(needs(status, professional), true);
  assert.equal(needs(status, client), false);
}
for (const status of ['quoted', 'responded']) {
  assert.equal(needs(status, client), true);
  assert.equal(needs(status, professional), false);
}
assert.equal(needs('in_progress', professional, null, ''), true);
assert.equal(needs('in_progress', client, null, ''), false);
for (const completion of [{ completion: 'requested' }, { openCharge: true }]) {
  assert.equal(needs('in_progress', client, completion, ''), true);
  assert.equal(needs('in_progress', professional, completion, ''), false);
}
assert.equal(needs('in_progress', client, null, 'requested'), true);
// Fora do fluxo ou status desconhecido nunca pede ação.
for (const status of ['completed', 'cancelled', 'disputed', 'scheduled', 'constructor', undefined]) {
  assert.equal(needs(status, client), false);
  assert.equal(needs(status, professional), false);
}
console.log('Pedidos quick filters: PASS');

// O resumo da lista precisa rodar inteiro para cliente e profissional.
const none = { dataset: {}, classList: { toggle() {} } };
for (const role of ['client', 'professional']) {
  const data = { qs: () => none, qsa: () => [] };
  const ns = { data };
  const window = { DokeOrders: ns, Doke: { session: { getCurrentUser: () => ({ role }) } } };
  const context = vm.createContext({ window, document: { body: none, documentElement: none } });
  for (const file of ['orders-intelligence.js', 'orders-render.js']) {
    vm.runInContext(fs.readFileSync('assets/js/pages/pedidos/' + file, 'utf8'), context);
  }
  assert.equal(ns.render.updateSummary([{ status: 'quoted' }]).byStatus.quoted, 1);
  assert.equal(none.dataset.ordersAudience, role);
}
console.log('Pedidos summary render: PASS');
