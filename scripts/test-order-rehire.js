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
assert.strictEqual(render({ ...done, status: 'cancelled' }, false), '', 'pedido cancelado não oferece');
assert.strictEqual(render({ ...done, dispute: { state: 'reembolsado' } }, false), '', 'quem foi reembolsado não recebe o convite');
console.log('PASS contratar de novo');
