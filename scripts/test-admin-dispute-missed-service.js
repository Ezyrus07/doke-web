'use strict';
// O suporte vê quantas vezes o profissional foi reembolsado por serviço que não aconteceu.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');

const window = {};
const listeners = new Map();
const document = {
  readyState: 'loading',
  addEventListener(name, listener) { listeners.set(name, listener); }
};
new Function('window', 'document', read('assets/js/components/review-dialog.js'))(window, document);
assert.strictEqual(typeof listeners.get('DOMContentLoaded'), 'function');
const source = read('assets/js/pages/admin.js');
const start = source.indexOf('  function missedServices(');
assert.ok(start >= 0, 'o painel não conta os serviços não feitos');
const missedServices = new Function('window', source.slice(start, source.indexOf('\n  }\n', start) + 4) + 'return missedServices;')(window);

const row = (professionalId, status, reason, reasonCode) => ({ professionalId, status, reason, reasonCode });
const disputes = [
  row('p1', 'reembolsado', 'Serviço não realizado'),
  row('p1', 'refunded', 'O profissional não apareceu. Ninguém veio.', 'professional_absent'),
  row('p1', 'reembolsado', 'Serviço incompleto'),
  row('p1', 'em_analise', 'Serviço não realizado'),
  row('p2', 'resolvida_profissional', 'Serviço não realizado')
];
assert.strictEqual(missedServices(disputes, 'p1'), 2);
assert.strictEqual(missedServices(disputes, 'p2'), 0);
assert.strictEqual(missedServices(disputes, ''), 0);
assert.ok(source.includes('missedServices(disputes, dispute.professionalId)'), 'a lista não usa a contagem');
assert.ok(read('admin.html').includes('components/review-dialog.js'), 'o painel não carrega o critério');
console.log('[admin-dispute-missed-service] ok');
