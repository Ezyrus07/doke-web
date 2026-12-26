'use strict';
// Curtidas viram a lista de publicações, na ordem da curtida; sem sessão ou com erro, nada é inventado.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, '..', 'assets/js/repositories/professional-portfolio-repository.js'), 'utf8');

function load({ likes, posts = [] }) {
  const calls = [];
  const builder = table => ({
    select() { return this; }, order() { return this; },
    limit: async () => likes,
    in: async (_, ids) => { calls.push(ids); return { data: posts.filter(post => ids.includes(post.id)) }; }
  });
  const root = { DokeSupabase: { getClient: () => ({ from: builder, storage: { from: () => ({ createSignedUrls: async paths => ({ data: paths.map(p => ({ path: p, signedUrl: 'url:' + p })) }) }) } }) } };
  new Function('window', source)(root);
  return { repository: root.DokeProfessionalPortfolioRepository, calls };
}

(async () => {
  const posts = [{ id: 'a', professional_id: 'p' }, { id: 'b', professional_id: 'p' }];
  const listed = await load({ likes: { data: [{ post_id: 'b' }, { post_id: 'oculta' }, { post_id: 'a' }] }, posts }).repository.listLiked();
  assert.deepStrictEqual(listed.map(post => post.id), ['b', 'a']);
  const none = load({ likes: { data: [] } });
  assert.deepStrictEqual(await none.repository.listLiked(), []);
  assert.strictEqual(none.calls.length, 0);
  await assert.rejects(load({ likes: { error: new Error('sem permissão') } }).repository.listLiked(), /sem permissão/);
  console.log('[liked-publications] ok');
})().catch(error => { console.error(error); process.exit(1); });
