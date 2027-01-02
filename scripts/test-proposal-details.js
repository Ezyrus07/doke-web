#!/usr/bin/env node
'use strict';
// Proposta com os mesmos itens: o envio leva os campos ao banco e o cartão mostra as linhas que voltam.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const service = read('assets/js/services/orders-service.js');
const script = read('assets/js/pages/mensagens.js');
const page = read('mensagens.html');

const send = async (details) => {
  const sent = [];
  const context = {
    window: {}, Date, Math, JSON, Promise,
    getCurrentUser: () => ({ id: 'pro-1' }),
    parseCurrencyValue: () => 280,
    saveStatus: (id, status, label, options) => { sent.push(options); return Promise.resolve({ proposalTimelineAvailable: true }); },
    canApproveProposalVersion: () => true
  };
  const start = service.indexOf('function submitProposalThroughApi');
  const source = service.slice(start, service.indexOf('function submitProposal(orderId', start));
  await vm.runInNewContext(source + ';submitProposalThroughApi', context)('order-1', 'R$ 280,00', 'À vista', details);
  return sent[0];
};

(async () => {
  const full = await send({ included: 'Troca da torneira', material: 'cliente', days: 2, excluded: '' });
  assert(full.description.startsWith('{"v":1,'), 'o banco reconhece a proposta pelo começo do texto');
  assert.deepStrictEqual(JSON.parse(full.description), {
    v: 1, resumo: 'Proposta enviada: R$ 280,00 (À vista).', inclui: 'Troca da torneira', material: 'cliente', prazo: 2, nao_inclui: ''
  });
  assert.strictEqual(full.amountCents, 28000);
  assert.strictEqual((await send(null)).description, 'Proposta enviada: R$ 280,00 (À vista).', 'sem itens, texto comum');

  ['included', 'material', 'days', 'excluded'].forEach((name) => assert(page.includes(`data-proposal-${name}`), `campo ${name} na janela`));
  assert(script.includes('field.hidden = isCharge'), 'a cobrança não mostra os campos da proposta');
  assert(script.indexOf('Escreva o que está incluído.') < script.indexOf('ordersService.submitProposal(orderId'), 'confere antes de enviar');

  const start = script.indexOf('const getFinancialCardPresentation');
  const present = vm.runInNewContext(script.slice(start, script.indexOf('// Um cartão por pedido', start)) + ';getFinancialCardPresentation', {
    isProposalMessage: (conversation, message) => message.type === 'proposal',
    getProposalCardPresentation: () => ({ details: ['já havia'] }),
    getChargeCardPresentation: () => ({ details: [] })
  });
  assert.deepStrictEqual([...present({}, { type: 'proposal', proposalItems: ['Inclui: x', 'Prazo: 2 dias'] }).details], ['Inclui: x', 'Prazo: 2 dias', 'já havia']);
  assert.deepStrictEqual([...present({}, { type: 'proposal' }).details], ['já havia'], 'propostas antigas continuam como eram');
  assert.deepStrictEqual([...present({}, { type: 'charge', proposalItems: ['x'] }).details], []);

  console.log('ok: proposta com itens');
})().catch((error) => { console.error(error); process.exit(1); });
