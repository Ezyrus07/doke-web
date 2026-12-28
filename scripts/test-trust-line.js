'use strict';
// Linha de confiança: dados reais, nada de zero, e nada na tela quando a leitura falha ou não vem linha.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
let answer = { data: null, error: null };
const query = { select: () => query, eq: () => query, maybeSingle: async () => answer };
const window = { DokeSupabase: { getClient: () => ({ from: () => query }) } };
vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/js/components/trust-line.js'), 'utf8'), { window, console: { warn() {} } });
const { show, describe, level } = window.KontratTrustLine;
const id = 'aaaaaaaa-1111-4111-8111-111111111111';
const row = { verification_status: 'verified', completed_orders_count: 12, reviews_count: 8, average_rating: '4.90', created_at: '2026-10-04T12:00:00Z' };

(async () => {
  assert.equal(describe(row, ['verified', 'jobs', 'since']), 'Identidade verificada · 12 serviços concluídos · Na Kontrat desde outubro de 2026');
  assert.equal(describe(row, ['rating', 'since']), '★ 4,9 (8 avaliações) · Na Kontrat desde outubro de 2026');
  assert.equal(describe({ verification_status: 'not_started', completed_orders_count: 0, reviews_count: 0 }, ['verified', 'jobs', 'rating', 'since']), 'Novo na Kontrat');

  assert.equal(describe({ verification_status: 'verified', completed_orders_count: 0, reviews_count: 4, created_at: row.created_at }, ['verified', 'jobs', 'since']), 'Identidade verificada · Na Kontrat desde outubro de 2026', 'com avaliação já não é novo');

  const at = (average_rating, reviews_count = 3) => level({ average_rating, reviews_count });
  assert.deepEqual([at(1.9), at(2), at(3), at(4), at(4.5), at(5, 2)], [1, 2, 3, 4, 5, 0], 'faixa pela média; poucas avaliações não acendem');

  const node = () => ({ dataset: {}, hidden: false, innerHTML: '' });
  const text = (element) => element.innerHTML.replace(/<[^>]*>/g, '');
  answer = { data: row, error: null };
  const ok = node(); await show(ok, id, ['jobs']);
  assert.deepEqual([ok.hidden, text(ok)], [false, 'Reputação: Ótima · 12 serviços concluídos']);
  assert.match(ok.innerHTML, /(<i><\/i>){4}<i class="is-on"><\/i>/);
  answer = { data: null, error: new Error('sem conexão') };
  const failed = node(); await show(failed, id.replace(/^a/, 'b'), ['jobs']);
  assert.deepEqual([failed.hidden, failed.innerHTML], [true, '']);
  answer = { data: null, error: null };
  const denied = node(); await show(denied, id.replace(/^a/, 'c'), ['jobs']);
  assert.deepEqual([denied.hidden, denied.innerHTML], [true, ''], 'sem linha visível para quem lê');

  answer = { data: row, error: null };
  const retry = node(); await show(retry, id.replace(/^a/, 'b'), ['jobs']);
  assert.match(text(retry), /12 serviços concluídos/, 'depois de uma falha, lê de novo');

  for (const file of ['perfil.html', 'detalhe-anuncio.html']) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(html, /data-trust-line/, file);
    assert.match(html, /components\/trust-line\.js\?v=/, file);
  }
  console.log('OK: linha de confiança');
})().catch((error) => { console.error(error); process.exit(1); });
