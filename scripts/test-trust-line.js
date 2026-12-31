'use strict';
// Linha de confiança: dados reais, nada de zero, e nada na tela quando a leitura falha ou não vem linha.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
let answer = { data: null, error: null };
const query = { select: () => query, eq: () => query, maybeSingle: async () => answer };
const photo = { dataset: {} };
const window = { document: { querySelector: () => photo }, DokeSupabase: { getClient: () => ({ from: () => query }) } };
vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/js/components/trust-line.js'), 'utf8'), { window, console: { warn() {} } });
const { show, describe, level } = window.KontratTrustLine;
const id = 'aaaaaaaa-1111-4111-8111-111111111111';
const row = { verification_status: 'verified', completed_orders_count: 12, reviews_count: 8, average_rating: '4.90', created_at: '2026-10-04T12:00:00Z' };

(async () => {
  const items = (data, parts) => Array.from(describe(data, parts));
  assert.deepEqual(items(row, ['verified', 'jobs', 'since']), ['Identidade verificada', '12 serviços concluídos', 'Desde outubro de 2026']);
  assert.deepEqual(items(row, ['rating', 'since']), ['4,9 · 8 avaliações', 'Desde outubro de 2026']);
  assert.deepEqual(items({ verification_status: 'not_started', completed_orders_count: 0, reviews_count: 0 }, ['verified', 'jobs', 'rating', 'since']), ['Novo na Kontrat']);
  assert.deepEqual(items({ verification_status: 'verified', completed_orders_count: 0, reviews_count: 4, created_at: row.created_at }, ['verified', 'jobs', 'since']), ['Identidade verificada', 'Desde outubro de 2026']);
  // Cada informação é uma etiqueta; a nota tem as estrelas pintadas até onde a média vai.
  answer = { data: row, error: null };
  const tagged = { dataset: {}, hidden: true, innerHTML: '' };
  await show(tagged, id.replace(/^a/, 'd'), ['rating', 'since']);
  assert.equal(tagged.innerHTML.match(/class="kontrat-trust-tag[ "]/g).length, 3, 'reputação, nota e data separadas');
  assert.match(tagged.innerHTML, /--trust-score:98%/, 'estrelas até 4,9');
  assert.match(tagged.innerHTML, /data-reputation="5"[^>]*>Reputação ótima</);

  const at = (average_rating, reviews_count = 3) => level({ average_rating, reviews_count });
  assert.deepEqual([at(1.9), at(2), at(3), at(4), at(4.5), at(5, 2)], [1, 2, 3, 4, 5, 0], 'cor pela média; poucas avaliações ficam sem cor');

  const node = () => ({ dataset: {}, hidden: false, innerHTML: '' });
  answer = { data: row, error: null };
  const ok = node(); ok.dataset.trustPhoto = '.foto'; await show(ok, id, ['jobs']);
  assert.equal(ok.hidden, false);
  assert.match(ok.innerHTML, /Reputação ótima<.*>12 serviços concluídos</);
  assert.equal(photo.dataset.reputation, '5', 'contorno da foto');
  answer = { data: null, error: new Error('sem conexão') };
  const failed = node(); failed.dataset.trustPhoto = '.foto'; await show(failed, id.replace(/^a/, 'b'), ['jobs']);
  assert.deepEqual([failed.hidden, failed.innerHTML], [true, '']);
  answer = { data: null, error: null };
  const denied = node(); await show(denied, id.replace(/^a/, 'c'), ['jobs']);
  assert.deepEqual([denied.hidden, denied.innerHTML], [true, ''], 'sem linha visível para quem lê');
  assert.equal(photo.dataset.reputation, undefined, 'sem leitura, sem cor');

  answer = { data: row, error: null };
  const retry = node(); await show(retry, id.replace(/^a/, 'b'), ['jobs']);
  assert.match(retry.innerHTML, /12 serviços concluídos/, 'depois de uma falha, lê de novo');

  // Nos números do perfil a nota é um número como os outros, e abre as avaliações.
  answer = { data: row, error: null };
  const stat = { dataset: { trustStat: '' }, hidden: true, innerHTML: '' };
  await show(stat, id.replace(/^a/, 'e'), ['rating']);
  assert.equal(stat.hidden, false);
  assert.match(stat.innerHTML, /<dt>8 avaliações<\/dt><dd>4,9<\/dd><a [^>]*href="#profile-reviews" data-profile-area/);
  answer = { data: { ...row, reviews_count: 0 }, error: null };
  const none = { dataset: { trustStat: '' }, hidden: false, innerHTML: 'x' };
  await show(none, id.replace(/^a/, 'f'), ['rating']);
  assert.deepEqual([none.hidden, none.innerHTML], [true, ''], 'sem avaliação não mostra nota');
  const reads = [];
  window.setTimeout = setTimeout;
  window.DokeSupabase = { getClient: () => ({ from: () => ({ select: () => ({ in: async (column, ids) => {
    reads.push(ids);
    return { data: [{ user_id: 'um', reviews_count: 4, average_rating: 4.8 }, { user_id: 'dois', reviews_count: 1, average_rating: 1 }], error: null };
  } }) }) }) };
  const face = () => ({ dataset: {}, tagName: 'IMG', alt: '' });
  const [first, second, third] = [face(), face(), face()];
  window.KontratTrustLine.frame(first, 'um');
  window.KontratTrustLine.frame(second, 'dois');
  window.KontratTrustLine.frame(third, 'três');
  await new Promise((done) => setTimeout(done, 5));
  assert.equal(JSON.stringify(reads), '[["um","dois","três"]]', 'uma leitura para todos os cartões');
  assert.deepEqual([first.dataset.reputation, first.alt], ['5', 'Reputação: Ótima']);
  assert.deepEqual([second.dataset.reputation, third.dataset.reputation], [undefined, undefined], 'poucas avaliações ou sem linha: borda branca');

  for (const file of ['perfil.html', 'perfil-profissional.html']) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(html, /data-trust-stat/, file + ': nota nos números');
    assert.match(html, /id="profile-reviews"[^>]*>\s*<p class="kontrat-trust-line"/, file + ': reputação e data dentro das avaliações');
  }

  for (const file of ['perfil.html', 'perfil-profissional.html', 'detalhe-anuncio.html']) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(html, /data-trust-line/, file);
    assert.match(html, /components\/trust-line\.js\?v=/, file);
  }
  console.log('OK: linha de confiança');
})().catch((error) => { console.error(error); process.exit(1); });
