'use strict';
// Tocar em Trabalhos abre Publicações só com as fotos dos serviços feitos pela Kontrat.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
const settings = read('scripts/test-settings-address.js');
const ME = '11111111-1111-4111-8111-111111111111';
const fake = new Function('return (' + settings.slice(settings.indexOf('const fake = ') + 13, settings.indexOf('\nconst saved = ')).trim().replace(/;$/, '') + ')')();
const professional = new Function('return (' + String(fake).replace(/'client'/g, "'professional'")
  .replace('user_profiles:', "professional_profiles: [{ user_id: me, setup_status: 'active', status: 'active', verification_status: 'verified', payload: {}, stats: {} }], user_profiles:") + ')')();
const OTHER = '33333333-3333-4333-8333-333333333333';
// Uma segunda profissional, para ver o perfil como visitante.
const visited = new Function('return (' + String(professional)
  .replace('professional_profiles: [', "professional_profiles: [{ user_id: '" + OTHER + "', setup_status: 'active', status: 'active', verification_status: 'verified', payload: {}, stats: {} }, ")
  .replace('user_profiles: [', "public_profile_role_projection: [{ user_id: '" + OTHER + "', username: 'bia', display_name: 'Bia Lima', role: 'professional' }], public_professional_profile_projection: [{ user_id: '" + OTHER + "', status: 'active', verification_status: 'verified', payload: {}, stats: {} }], user_profiles: [")
  .replace('user_profiles: [', "user_profiles: [{ user_id: '" + OTHER + "', username: 'bia', display_name: 'Bia Lima' }, ") + ')')();
const job = { id: '22222222-2222-4222-8222-222222222222', professional_id: ME, description: 'Pintura da sala', order_id: 'o1', photos: [] };

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(ROOT, decodeURIComponent(request.url.split('?')[0]).slice(1));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' }[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    // A consulta pede ao banco só as publicações que vieram de um pedido.
    const blank = await browser.newPage();
    await blank.setContent('<body></body>');
    await blank.evaluate(() => {
      window.calls = [];
      const query = {};
      ['select', 'eq', 'order', 'range', 'not'].forEach((name) => { query[name] = (...args) => { window.calls.push([name, ...args]); return query; }; });
      query.then = (done) => done({ data: [], error: null });
      window.DokeSupabase = { getClient: () => ({ from: () => query, storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) } }) };
    });
    await blank.addScriptTag({ content: read('assets/js/repositories/professional-portfolio-repository.js') });
    const nots = () => blank.evaluate(() => window.calls.filter((call) => call[0] === 'not'));
    await blank.evaluate((id) => window.DokeProfessionalPortfolioRepository.list(id), ME);
    assert.deepEqual(await nots(), []);
    await blank.evaluate((id) => window.DokeProfessionalPortfolioRepository.list(id, 0, 100, { jobs: true }), ME);
    assert.deepEqual(await nots(), [['not', 'order_id', 'is', null]]);
    await blank.close();

    // Perfil próprio e perfil público (visto por quem não é o dono).
    for (const [address, width] of [['perfil-profissional.html', 390], ['perfil.html?id=' + OTHER, 1366]]) {
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await context.addInitScript(visited, { me: ME, logged: true });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(base + '/' + address);
      await page.waitForFunction(() => document.querySelector('#profile-posts[data-jobs-ready]') && !document.querySelector('.profile-feed[hidden]'));
      await page.evaluate((post) => {
        window.asked = [];
        window.DokeProfessionalPortfolioRepository = { list: async (id, from, size, options) => { window.asked.push(options); if (window.fail) throw new Error('QA'); return window.none ? [] : [post]; } };
      }, job);
      const open = () => page.evaluate(() => document.querySelector('[data-open-jobs]').click());
      const posts = page.locator('#profile-posts');
      const chip = (name) => posts.getByRole('button', { name, exact: true });

      await open();
      await posts.getByText('Serviço feito pela Kontrat').waitFor();
      assert.ok(page.url().includes(address), 'ficou na página pedida: ' + page.url());
      assert.equal(await posts.isVisible(), true, 'a aba Publicações abre');
      assert.deepEqual(await page.evaluate(() => window.asked), [{ jobs: true }]);
      assert.equal(await chip('Feitos pela Kontrat').getAttribute('aria-pressed'), 'true');
      assert.equal(await posts.locator('[data-portfolio-list]').isVisible(), false, 'a lista completa sai de cena');
      await chip('Todas').click();
      assert.equal(await posts.locator('[data-jobs-grid]').isVisible(), false);
      assert.equal(await chip('Todas').getAttribute('aria-pressed'), 'true');

      await page.evaluate(() => { window.none = true; });
      await open();
      await posts.getByText('Ainda não há fotos dos trabalhos.').waitFor();
      await page.evaluate(() => { window.fail = true; });
      await open();
      await posts.getByText('Não foi possível carregar agora. Tente novamente.').waitFor();
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log('PASS Trabalhos abre as fotos dos serviços');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
  }
})().catch((error) => { console.error(error); process.exit(1); });
