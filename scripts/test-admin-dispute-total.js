'use strict';
// O admin decide o pedido inteiro, então precisa ver a soma de todos os valores dele.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '..', 'assets/js/pages/admin.js'), 'utf8').replace(/\r\n/g, '\n');
const start = source.indexOf('  function disputeTotal(');
const disputeTotal = new Function(source.slice(start, source.indexOf('\n  }\n', start) + 4) + 'return disputeTotal;')();

const transactions = [
  { orderId: 'a', type: 'payment', grossAmount: 200 },
  { orderId: 'a', type: 'refund', grossAmount: 0, netAmount: -50 },
  { orderId: 'a', type: 'withdraw', grossAmount: 10 },
  { orderId: 'b', type: 'payment', grossAmount: 999 }
];
assert.strictEqual(disputeTotal({ orderId: 'a' }, transactions), 250);
assert.strictEqual(disputeTotal({ orderId: 'c' }, transactions), 0);
assert.strictEqual(disputeTotal({}, transactions), 0);
assert.ok(source.includes('disputeTotal(dispute, transactions)); }).join'), 'a lista não usa o total');
console.log('[admin-dispute-total] ok');
