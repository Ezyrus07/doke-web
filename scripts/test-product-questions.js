// Perguntas e avaliações na página do produto: quem pergunta, quem responde, visitante e falha.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };
const html = fs.readFileSync(path.join(root, 'produto.html'), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '')
  .replace(/<section class="doke-document-preloader"[\s\S]*?<\/section>/, '');
const SCRIPTS = ['core/error-text.js', 'components/profile-products.js', 'components/store-card.js', 'components/product-view.js',
  'components/comment-panel.js', 'components/profile-questions.js', 'pages/produto.js'];

function fake({ viewer, broken }) {
  const db = {
    products: [{ id: 'Bolo', seller_id: 'dono', category_id: 'comidas', name: 'Bolo', description: 'Feito em casa.', city: 'Salvador',
      state: 'BA', offers_pickup: true, offers_delivery: true, review_status: 'approved', paused: false, product_media: [],
      product_variants: [{ id: 'a', label: 'Único', price_cents: 1000, stock: 2, sort_order: 0 }] }],
    user_profiles: [{ user_id: 'dono', username: 'maria' }]
  };
  const questions = [{ id: 'q1', question: 'Tem de chocolate?', answer: 'Tem, sim.', asker: 'joao', mine: false, created_at: '2026-12-20T12:00:00Z' }];
  window.log = [];
  const query = (table) => {
    const tests = [];
    const q = { select: () => q, order: () => q, limit: () => q, ilike: () => q,
      eq: (k, v) => { tests.push((r) => r[k] === v); return q; },
      in: (k, v) => { tests.push((r) => v.includes(r[k])); return q; },
      then: (resolve) => resolve({ data: (db[table] || []).filter((r) => tests.every((t) => t(r))), error: null }) };
    return q;
  };
  window.DokeSupabase = { getClient: () => ({
    auth: { getSession: async () => ({ data: { session: viewer ? { user: { id: viewer } } : null } }) },
    from: query,
    storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) },
    rpc: async (name, args) => {
      window.log.push([name, args]);
      if (broken) return { error: { message: 'fora do ar' } };
      if (name === 'list_product_questions') return { data: questions.slice(), error: null };
      if (name === 'ask_product_question') {
        if (args.p_question === 'demais') return { error: { message: 'DOKE_QUESTION_LIMIT' } };
        questions.unshift({ id: 'q2', question: args.p_question, answer: null, asker: 'eu', mine: true, created_at: '2026-12-21T12:00:00Z' });
      }
      if (name === 'answer_product_question') questions.find((row) => row.id === args.p_id).answer = args.p_answer;
      return { data: null, error: null };
    }
  }) };
}

(async () => {
  const server = http.createServer((request, response) => {
    const url = decodeURIComponent(request.url.split('?')[0]);
    if (url === '/produto.html') { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return response.end(html); }
    const file = path.join(root, url);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const open = async (options, width = 1280) => {
    const tab = await browser.newPage({ viewport: { width, height: 900 } });
    await tab.route((u) => !u.href.startsWith(origin), (route) => route.abort());
    await tab.goto(origin + '/produto.html?id=Bolo');
    await tab.evaluate(fake, options);
    for (const script of SCRIPTS) await tab.addScriptTag({ url: origin + '/assets/js/' + script });
    await tab.locator('#perguntas').waitFor();
    return tab;
  };
  try {
    for (const width of [1280, 768, 390]) {
      const tab = await open({ viewer: 'eu' }, width);
      const box = tab.locator('#perguntas');
      await box.getByText('Tem, sim.').waitFor();
      assert.equal(await box.getByRole('button', { name: 'Responder' }).count(), 0, 'cliente não responde');
      await box.getByRole('textbox').fill('Entrega sábado?');
      await box.getByRole('button', { name: 'Perguntar' }).click();
      await box.getByText('Entrega sábado?').waitFor();
      assert.deepStrictEqual(await tab.evaluate(() => window.log.find(([name]) => name === 'ask_product_question')[1]),
        { p_product_id: 'Bolo', p_question: 'Entrega sábado?' });
      await box.getByRole('textbox').fill('demais');
      await box.getByRole('button', { name: 'Perguntar' }).click();
      await box.getByText('Espere a resposta das suas 3 perguntas').waitFor();
      assert.equal(await box.getByRole('textbox').inputValue(), 'demais', 'o texto não se perde');
      // Avaliar ainda não existe: fica explicado, sem botão.
      assert.match(await tab.locator('#avaliacoes').innerText(), /Só quem comprou e recebeu pode avaliar/);
      assert.equal(await tab.locator('#avaliacoes button').count(), 0);
      assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sem sobra lateral em ' + width);
      if (process.env.SHOTS) await tab.screenshot({ path: process.env.SHOTS + '/perguntas-' + width + '.png', fullPage: true });
      await tab.close();
    }
    let tab = await open({ viewer: 'dono' });
    await tab.locator('#perguntas').getByText('Tem, sim.').waitFor();
    assert.equal(await tab.getByRole('button', { name: 'Perguntar' }).count(), 0, 'quem vende não pergunta a si');
    assert.equal(await tab.locator('#perguntas').getByRole('button', { name: 'Editar' }).count(), 1);
    await tab.close();

    tab = await open({ viewer: null });
    await tab.getByRole('link', { name: 'Entre para perguntar' }).waitFor();
    await tab.close();

    tab = await open({ viewer: 'eu', broken: true });
    await tab.locator('#perguntas').getByText('Não foi possível falar com o servidor').waitFor();
    await tab.close();
    console.log('Product questions: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
