'use strict';
// Publicação com vídeo: sucesso, falha no envio e usuário sem permissão.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'assets/js/repositories/professional-portfolio-repository.js'), 'utf8');

function repository({ userId = 'dono', uploadError = null, posts = [] } = {}) {
  const sent = { uploads: [], rows: [] };
  const query = { select: () => query, eq: () => query, order: () => query, limit: async () => ({ data: posts }), range: async () => ({ data: posts }),
    insert: async row => { sent.rows.push(row); return {}; } };
  const api = {
    auth: { getUser: async () => ({ data: { user: { id: userId } } }) },
    from: () => query,
    storage: { from: () => ({
      upload: async (name, file, options) => { sent.uploads.push([name, options.contentType]); return { error: uploadError }; },
      createSignedUrls: async names => ({ data: names.map(name => ({ path: name, signedUrl: 'url:' + name })) })
    }) }
  };
  const window = { DokeSupabase: { getClient: () => api } };
  vm.runInNewContext(source, { window });
  return { repo: window.DokeProfessionalPortfolioRepository, sent };
}

const draft = () => ({ id: 'p1', description: 'Obra', file: { type: 'image/webp' }, video: { type: 'video/mp4' }, videoFrame: '1/50/50' });

(async () => {
  const ok = repository();
  await ok.repo.publish('dono', draft());
  assert.deepStrictEqual(ok.sent.uploads, [['dono/p1', 'image/webp'], ['dono/p1-2', 'video/mp4']]);
  assert.strictEqual(ok.sent.rows[0].has_video, true);
  assert.strictEqual(ok.sent.rows[0].video_frame, '1/50/50');
  assert.strictEqual(ok.sent.rows[0].photo_count, undefined);

  const failed = repository({ uploadError: { statusCode: '413' } });
  await assert.rejects(failed.repo.publish('dono', draft()));
  assert.strictEqual(failed.sent.rows.length, 0, 'sem arquivo não há publicação');

  const other = repository({ userId: 'outra' });
  await assert.rejects(other.repo.publish('dono', draft()));
  assert.strictEqual(other.sent.uploads.length, 0);

  const [post] = await repository({ posts: [{ id: 'p1', professional_id: 'dono', has_video: true }] }).repo.list('dono');
  assert.strictEqual(post.video, 'url:dono/p1-2');
  assert.deepStrictEqual([...post.photos], ['url:dono/p1'], 'o vídeo não entra na lista de fotos');

  // O corte só é oferecido quando o banco tem a função; sem ela, nada de erro na tela.
  for (const error of [null, { code: 'PGRST202' }]) {
    const window = { DokeSupabase: { getClient: () => ({ rpc: async () => ({ error }) }) } };
    vm.runInNewContext(source, { window });
    assert.strictEqual(await window.DokeProfessionalPortfolioRepository.supportsTrim(), !error);
  }

  console.log('[publication-video] ok');
})().catch(error => { console.error(error); process.exit(1); });
