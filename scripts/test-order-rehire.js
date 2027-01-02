'use strict';
// Pedido concluído: quem contratou pode contratar de novo, com o mesmo anúncio ou o mesmo profissional.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const source = fs.readFileSync(path.join(__dirname, '..', 'assets/js/pages/pedidos-local-orders.js'), 'utf8').replace(/\r\n/g, '\n');
const extract = (name) => {
  const start = source.indexOf(`  function ${name}(`);
  assert.ok(start >= 0, `${name} existe`);
  return source.slice(start, source.indexOf('\n  }\n', start) + 4);
};
const build = () => new Function(`
  const escapeHtml = (v) => String(v).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
  const normalizeStatusToken = (v) => String(v || '').toLowerCase();
  const getWalletDisputeForOrder = (order) => order.dispute || null;
  const getOrderDisputePresentation = (dispute) => dispute;
  const renderReviewAction = () => '';
  const getCompletionState = () => null;
  ${extract('renderRehireAction')}
  ${extract('getServiceCategory')}
  ${extract('renderReplaceAction')}
  ${extract('renderCompletionAction')}
  return renderCompletionAction;
`)();
const render = build();
const done = { id: 'o1', status: 'completed', remoteServiceId: 'servico-1', professionalId: 'pro-1' };

assert.match(render(done, false), /href="detalhe-anuncio\.html\?id=servico-1&amp;orcamento=1"/, 'abre o pedido de orçamento do mesmo anúncio');
assert.match(render(done, false), /Contratar de novo/);
assert.match(render({ ...done, remoteServiceId: '' }, false), /href="perfil\.html\?id=pro-1"/, 'sem anúncio, vai ao perfil do profissional');
assert.strictEqual(render({ ...done, remoteServiceId: '', professionalId: '' }, false), '', 'sem destino, sem botão');
assert.strictEqual(render(done, true), '', 'o profissional não contrata a si mesmo');
// Pedido que não foi para a frente: o caminho é outra pessoa do mesmo serviço, nunca a mesma.
const lost = { ...done, status: 'cancelled', serviceCategory: 'Pintura & Reformas', serviceTitle: 'Pintura de parede' };
assert.match(render(lost, false), /href="resultados\.html\?category=Pintura%20%26%20Reformas"/);
assert.match(render(lost, false), /Procurar outra pessoa/);
assert.doesNotMatch(render(lost, false), /Contratar de novo/);
assert.match(render({ ...lost, serviceCategory: '' }, false), /href="resultados\.html\?q=Pintura%20de%20parede"/, 'sem categoria, procura pelo nome');
assert.strictEqual(render({ ...lost, serviceCategory: '', serviceTitle: '' }, false), '', 'sem o que procurar, sem botão');
assert.match(render(lost, false), /data-order-replace="o1"/, 'o toque sabe de qual pedido levar o texto');
assert.strictEqual(render(lost, true), '', 'só para quem contratou');
for (const refusalReason of ['Não preciso mais', 'Contratei outra pessoa', 'Mudei de ideia: vou esperar']) assert.strictEqual(render({ ...lost, refusalReason }, false), '', refusalReason);
assert.match(render({ ...lost, refusalReason: 'Não tenho agenda' }, false), /Procurar outra pessoa/);
assert.strictEqual(render({ ...done, dispute: { state: 'reembolsado' } }, false), '', 'quem foi reembolsado não recebe o convite');
// O toque guarda o texto do pedido certo; sem categoria ou sem texto, não guarda nada.
const carry = (orders, id) => {
  const saved = {};
  const window = { sessionStorage: { setItem: (key, value) => { saved[key] = JSON.parse(value); } } };
  new Function('window', 'loadedOrders', extract('getServiceCategory') + extract('carryRequestText') + 'return carryRequestText;')(window, orders)({ target: { closest: () => ({ dataset: { orderReplace: id } }) } });
  return saved['kontrat.guide.request'];
};
const other = { id: 'o2', serviceCategory: 'Elétrica', details: 'Trocar a tomada.' };
assert.deepStrictEqual(carry([other, { ...lost, details: 'Pintar a sala.' }], 'o1'), { category: 'Pintura & Reformas', text: 'Pintar a sala.' });
assert.strictEqual(carry([{ ...lost, serviceCategory: '', details: 'Pintar a sala.' }], 'o1'), undefined);
assert.strictEqual(carry([{ ...lost, details: '' }], 'o1'), undefined);
console.log('PASS contratar de novo');
