/* Lembrete de avaliação: o endereço abre a janela certa, uma vez, e não pergunta o que já foi avaliado. */
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('assets/js/components/review-dialog.js', 'utf8');

async function run(search, { reviewed = [], fail = false, session = true } = {}) {
  const asked = [];
  let address = 'https://kontrat.test/produtos.html' + search;
  const query = { select: () => query, eq: async () => (fail ? { error: { message: 'sem permissão' } }
    : { data: [{ product_id: 'bolo', name: 'Bolo' }, { product_id: 'pao', name: 'Pão' }, { product_id: 'bolo', name: 'Bolo' }] }) };
  const api = { from: () => query, rpc: async () => ({ data: reviewed.map((product_id) => ({ product_id })) }) };
  const window = {
    location: { get href() { return address; } },
    history: { state: null, replaceState: (_state, _title, url) => { address = url; } },

    DokeSupabase: session ? { getClient: () => api } : null,
    DokeChatDialog: { open: async (options) => { asked.push(/doke-chat-dialog__empty">([^<]*)</.exec(options.bodyHtml)?.[1]); return true; } }
  };
  const context = vm.createContext({ window, document: { readyState: 'complete', addEventListener: () => {} }, console: { warn: () => {} }, URL });
  vm.runInContext(source, context);
  await new Promise((done) => setTimeout(done, 5));
  return { asked: asked.join(','), address };
}

(async () => {
  let got = await run('?ver=pedidos&avaliar_produto=o1');
  assert.strictEqual(got.asked, 'Bolo,Pão', 'um por produto');
  assert.strictEqual(got.address, 'https://kontrat.test/produtos.html?ver=pedidos', 'recarregar não pergunta de novo');
  assert.strictEqual((await run('?avaliar_produto=o1', { reviewed: ['bolo'] })).asked, 'Pão', 'não repete o avaliado');
  assert.strictEqual((await run('?avaliar_produto=o1', { fail: true })).asked, '', 'pedido de outra pessoa: nada abre');
  assert.strictEqual((await run('?avaliar_produto=o1', { session: false })).asked, '');
  assert.strictEqual((await run('?ver=pedidos')).asked, '', 'sem lembrete no endereço, nada abre');
  console.log('OK: avaliação pelo lembrete');
})().catch((error) => { console.error(error); process.exit(1); });
