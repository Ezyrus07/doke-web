'use strict';
// Workers: só vídeos chegam à fileira; erro do banco não vira lista vazia; visitante sem sessão lê.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'assets/js/repositories/professional-portfolio-repository.js'), 'utf8');

function repository(result) {
  const filters = [];
  const query = { select: () => query, order: () => query, is: () => query, eq: (...args) => { filters.push(args); return query; }, limit: async () => result };
  // Sem api.auth: a leitura não depende de haver alguém logado.
  const api = { from: () => query, storage: { from: () => ({ createSignedUrls: async names => ({ data: names.map(name => ({ path: name, signedUrl: name })) }) }) } };
  const window = { DokeSupabase: { getClient: () => api } };
  vm.runInNewContext(source, { window });
  return { repo: window.DokeProfessionalPortfolioRepository, filters };
}

(async () => {
  const videos = repository({ data: [{ id: 'v', professional_id: 'p', has_video: true }] });
  const [post] = await videos.repo.listRecent(12, undefined, { video: true });
  assert.deepStrictEqual(videos.filters, [['has_video', true]]);
  assert.strictEqual(post.video, 'p/v-2');

  const photos = repository({ data: [] });
  await photos.repo.listRecent(8, undefined, { video: false });
  assert.deepStrictEqual(photos.filters, [['has_video', false]]);

  await assert.rejects(repository({ error: new Error('sem permissão') }).repo.listRecent(12, undefined, { video: true }));
  console.log('[workers-feed] ok');
})().catch(error => { console.error(error); process.exit(1); });
