'use strict';
// Em conta real a decisão do admin vai ao servidor; sem permissão ou sem servidor, é recusada.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '..', 'assets/js/services/wallet-service.js'), 'utf8').replace(/\r\n/g, '\n');
const start = source.indexOf('  function resolveDispute(payload) {');
const body = source.slice(start, source.indexOf('\n    var disputes = repository.listDisputes', start)) + '\n  }\n';

function run({ admin = true, status = { remoteMutationRequired: true }, resolution = 'profissional' }) {
  const sent = [];
  const repository = { getProviderStatus: () => status, resolveDispute: async payload => { sent.push(payload); return { resolution: payload.resolution }; } };
  const resolveDispute = new Function('getCurrentUser', 'assertAdminAction', 'normalizeText', 'shouldUseWalletApi', 'canSimulateOrderDisputes', 'getRepository',
    body + 'return resolveDispute;')(() => ({}), () => { if (!admin) throw new Error('Ação restrita'); },
    value => String(value || ''), () => false, () => false, () => repository);
  return { sent, result: Promise.resolve().then(() => resolveDispute({ disputeId: 'd1', resolution })) };
}

(async () => {
  for (const [input, expected] of [['profissional', 'profissional'], ['refund', 'cliente']]) {
    const call = run({ resolution: input });
    await call.result;
    assert.deepStrictEqual(call.sent, [{ disputeId: 'd1', resolution: expected, reason: '' }]);
  }
  for (const [options, message] of [[{ admin: false }, /restrita/], [{ status: { remoteMutationRequired: false } }, /indisponível/], [{ resolution: 'metade' }, /Informe/]]) {
    const call = run(options);
    await assert.rejects(call.result, message);
    assert.strictEqual(call.sent.length, 0);
  }
  console.log('[admin-dispute-server-authority] ok');
})().catch(error => { console.error(error); process.exit(1); });
