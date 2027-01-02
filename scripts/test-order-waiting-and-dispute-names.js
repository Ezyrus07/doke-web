'use strict';
// Conclusão enviada aparece como espera; o admin vê os nomes das partes.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');

const intelligence = read('assets/js/pages/pedidos/orders-intelligence.js');
const start = intelligence.indexOf('  const getNextAction');
const nextAction = new Function('getRisk', 'audienceOf',
  intelligence.slice(start, intelligence.indexOf('  const getPriorityScore')) + 'return getNextAction;')(
  () => ({ level: 'low' }), order => order.viewerRole);
const sent = { status: 'in_progress', completionSent: true };
assert.strictEqual(nextAction({ ...sent, viewerRole: 'professional' }).title, 'Aguardando o cliente aprovar');
assert.strictEqual(nextAction({ ...sent, viewerRole: 'professional' }).waiting, true);
assert.strictEqual(nextAction({ ...sent, viewerRole: 'client' }).title, 'Aprove ou conteste o serviço');
assert.strictEqual(nextAction({ status: 'in_progress', viewerRole: 'professional' }).title, 'Acompanhar atendimento');

const repository = read('assets/js/repositories/finance-repository.js');
const from = repository.indexOf('  function nameDisputeParties');
const nameParties = new Function('isUuid', 'normalizeText', 'warnRemote',
  repository.slice(from, repository.indexOf('\n  }\n', from) + 5) + 'return nameDisputeParties;')(
  value => Boolean(value), value => String(value || ''), () => {});
const client = result => ({ from: () => ({ select: () => ({ in: async () => result }) }) });
(async () => {
  const disputes = [{ clientId: 'c', professionalId: 'p' }];
  await nameParties(client({ data: [{ user_id: 'c', display_name: 'Ana' }, { user_id: 'p', display_name: 'Beto' }] }), disputes);
  assert.deepStrictEqual([disputes[0].clientName, disputes[0].professionalName], ['Ana', 'Beto']);
  const refused = [{ clientId: 'c', professionalId: 'p' }];
  await nameParties(client({ error: new Error('sem permissão') }), refused);
  assert.strictEqual(refused[0].clientName, undefined);
  console.log('[order-waiting-and-dispute-names] ok');
})().catch(error => { console.error(error); process.exit(1); });

// O armazenamento local mantém os nomes e o serviço.
const wallet = read('assets/js/repositories/wallet-repository.js');
const at = wallet.indexOf('  function normalizeDispute(raw)');
const normalizeDispute = new Function('nowIso', 'normalizeDisputeStatus', 'normalizeText', 'normalizeProfessionalId', 'createDisputeId',
  wallet.slice(at, wallet.indexOf('\n  }\n', at) + 5) + 'return normalizeDispute;')(
  () => '', value => value, value => String(value || ''), value => value, () => 'novo');
const stored = normalizeDispute({ id: 'd', clientName: 'Ana', professionalName: 'Beto', serviceTitle: 'Pintura' });
assert.deepStrictEqual([stored.clientName, stored.professionalName, stored.serviceTitle], ['Ana', 'Beto', 'Pintura']);
