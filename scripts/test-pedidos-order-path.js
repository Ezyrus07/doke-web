'use strict';
// As etapas seguem o status do pedido e aparecem no detalhe; fora do fluxo, não há caminho.
const fs = require('fs'), vm = require('vm'), assert = require('node:assert/strict');
const source = fs.readFileSync('assets/js/pages/pedidos-local-orders.js', 'utf8').replace(/\r\n/g, '\n');
const block = source.slice(source.indexOf('var PATH_STEPS'), source.indexOf('function createOrderCard'));
const start = block.slice(0, block.indexOf('\n  }\n', block.indexOf('function getPathStep')) + 5);
const path = vm.runInNewContext(start + '({ getPathStep, PATH_STEPS })');
assert.equal(path.PATH_STEPS.join('|'), 'Pedido|Proposta|Pago|Feito|Aprovado');
assert.equal(path.getPathStep('pending'), 0);
assert.equal(path.getPathStep('quoted'), 1);
assert.equal(path.getPathStep('in_progress', false), 2);
assert.equal(path.getPathStep('in_progress', true), 3);
assert.equal(path.getPathStep('completed'), 4);
for (const status of ['cancelled', 'disputed', 'desconhecido', 'constructor']) assert.equal(path.getPathStep(status), -1);
console.log('Pedidos order path: PASS');
