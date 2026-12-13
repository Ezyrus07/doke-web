'use strict';
// O caminho do cartão segue o status do pedido e some quando o pedido sai do fluxo.
const fs = require('fs'), vm = require('vm'), assert = require('node:assert/strict');
const source = fs.readFileSync('assets/js/pages/pedidos-local-orders.js', 'utf8').replace(/\r\n/g, '\n');
const block = source.slice(source.indexOf('var PATH_STEPS'), source.indexOf('function createOrderCard'));
const path = vm.runInNewContext(block + '({ getPathStep, renderOrderPath })');
assert.equal(path.getPathStep('pending'), 0);
assert.equal(path.getPathStep('quoted'), 1);
assert.equal(path.getPathStep('in_progress', false), 2);
assert.equal(path.getPathStep('in_progress', true), 3);
assert.equal(path.getPathStep('completed'), 4);
for (const status of ['cancelled', 'disputed', 'desconhecido', 'constructor']) assert.equal(path.getPathStep(status), -1);
assert.equal(path.renderOrderPath(-1), '');
assert.equal(path.renderOrderPath(4), '');
assert.match(path.renderOrderPath(1), /data-step="done">Pedido<\/li><li data-step="current" aria-current="step">Proposta/);
console.log('Pedidos order path: PASS');
