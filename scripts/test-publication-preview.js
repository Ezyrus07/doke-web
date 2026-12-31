'use strict';
// Prévia do link: o que o WhatsApp lê em /p/<código> e o endereço que o compartilhar usa.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const id = '11111111-2222-4333-8444-555555555555';
const owner = 'aaaaaaaa-2222-4333-8444-555555555555';

// Banco falso: cada consulta responde pelo trecho do endereço.
function server({ post, name, failing } = {}) {
  const calls = [];
  const { createHandler } = require('../api/publicacao');
  const handler = createHandler({
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      const body = url.includes('/professional_portfolio_posts') ? (post ? [post] : [])
        : url.includes('/user_profiles') ? (name ? [name] : [])
          : { signedURL: '/object/sign/professional-portfolio/' + owner + '/' + id + '?token=abc&x=1' };
      return { ok: !failing, json: async () => body };
    }
  });
  return async (query, method = 'GET') => {
    const res = { headers: {}, setHeader(key, value) { this.headers[key.toLowerCase()] = value; }, end(value) { this.body = value || ''; } };
    await handler({ method, url: query.startsWith('/') ? query : '/api/publicacao?' + query }, res);
    return { res, calls };
  };
}

(async () => {
  const post = { id, professional_id: owner, description: 'Pintura "nova" <script>alert(1)</script>\nsegunda linha', has_video: false };
  let { res, calls } = await server({ post, name: { username: 'ana' } })('id=' + id);
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert(res.body.includes('<meta property="og:title" content="@ana na Kontrat">'), res.body);
  assert(res.body.includes('content="Pintura &quot;nova&quot; &lt;script&gt;alert(1)&lt;/script&gt; segunda linha"'), res.body);
  assert(!res.body.includes('<script'), 'texto da publicação não vira código');
  assert(/property="og:image" content="https:\/\/[a-z]+\.supabase\.co\/storage\/v1\/object\/sign\/[^"]+token=abc&amp;x=1"/.test(res.body), res.body);
  assert(res.body.includes('content="0;url=/inicio.html?publicacao=' + id + '"'), 'quem toca vai para a publicação');
  // Só a chave pública: o que a prévia mostra é o que um visitante já vê.
  for (const call of calls) assert.match(call.options.headers.apikey, /^sb_publishable_/);

  // Atrás do redirecionamento o servidor pode receber o endereço curto.
  ({ res } = await server({ post, name: { username: 'ana' } })('/p/' + id));
  assert.equal(res.statusCode, 200);

  // A foto da prévia vale pouco tempo: publicação retirada não fica um dia no ar.
  ({ calls } = await server({ post })('id=' + id));
  assert.equal(JSON.parse(calls.find((call) => call.url.includes('/object/sign/')).options.body).expiresIn, 3600);

  // Apagada ou escondida: sem foto nem texto, e a pessoa cai no aviso do site.
  ({ res } = await server()('id=' + id));
  assert.equal(res.statusCode, 404);
  assert(!res.body.includes('og:image'));
  assert(res.body.includes('/inicio.html?publicacao=' + id));

  // Código inválido não chega ao banco nem aparece na página.
  ({ res, calls } = await server({ post })('id=%22%3E%3Cscript%3E'));
  assert.equal(res.statusCode, 404);
  assert.equal(calls.length, 0);
  assert(!res.body.includes('<script'));
  assert(res.body.includes('content="0;url=/inicio.html"'));

  ({ res } = await server({ post, failing: true })('id=' + id));
  assert.equal(res.statusCode, 503);
  assert.equal(res.headers['cache-control'], 'no-store');
  ({ res, calls } = await server({ post })('id=' + id, 'POST'));
  assert.equal(res.statusCode, 405);

  const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  assert.deepEqual(config.rewrites, [{ source: '/p/:id', destination: '/api/publicacao?id=:id' }]);

  // No site: o endereço de fora é /p/; no computador, onde ele não existe, continua o de sempre.
  for (const [origin, expected] of [
    ['https://kontrat.example', 'https://kontrat.example/p/' + id],
    ['http://127.0.0.1:5501', 'http://127.0.0.1:5501/inicio.html?publicacao=' + id],
    ['http://localhost:5501', 'http://localhost:5501/inicio.html?publicacao=' + id],
    ['http://192.168.0.10:5501', 'http://192.168.0.10:5501/inicio.html?publicacao=' + id]
  ]) {
    const window = { location: { origin, href: origin + '/inicio.html', hostname: new URL(origin).hostname }, addEventListener() {} };
    const document = { addEventListener() {}, querySelectorAll: () => [] };
    vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/js/components/publication-link.js'), 'utf8'), { window, document, URL });
    const link = window.DokePublicationLink;
    assert.equal(link.publicUrl(link.url(id)), expected);
    assert.equal(link.identify(origin + '/p/' + id), id, 'o link colado numa conversa vira cartão');
    assert.equal(link.publicUrl('https://kontrat.example/detalhe-anuncio.html?id=1'), 'https://kontrat.example/detalhe-anuncio.html?id=1');
  }
  // Quem toca no link de um vídeo cai no worker; no de uma foto, na publicação.
  for (const video of [undefined, 'clip.mp4']) {
    const opened = [];
    const window = {
      location: { search: '?publicacao=p1' },
      supabase: {},
      DokeProfessionalPortfolioRepository: { listRecent: async () => [{ id: 'p1', professional_id: 'ana', video }] },
      DokeSupabase: { getClient: () => ({ from: () => ({ select: () => ({ in: async () => ({ data: [{ user_id: 'ana', username: 'ana' }] }) }) }) }) },
      DokePublicationModal: { open: () => opened.push('publicação') },
      DokeHomeWorkers: { open: (posts, chosen, trigger, authors) => opened.push('worker ' + authors.get('ana').name) }
    };
    const document = { addEventListener() {}, getElementById: (name) => name === 'home-publications-track' ? { isConnected: true, dataset: {} } : null, querySelector: () => null };
    vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/js/pages/home/publications.js'), 'utf8'), { window, document, URLSearchParams, console });
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.deepEqual(opened, [video ? 'worker @ana' : 'publicação']);
  }
  console.log('[publication-preview] ok');
})().catch((error) => { console.error(error); process.exit(1); });
