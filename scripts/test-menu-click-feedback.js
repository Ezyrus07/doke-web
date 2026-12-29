// Ao clicar no menu, o destino é marcado e a tela mostra o esqueleto, mesmo com a página nova ainda chegando.
const assert = require('node:assert'), fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };

(async () => {
  let slow = false;
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    setTimeout(() => {
      response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(response);
    }, slow ? 2000 : 0);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const [name, width, menu] of [['computador', 1280, '.sidebar .nav-link'], ['tablet', 820, null], ['celular', 390, '.doke-mobile-bottom-nav__item']]) {
      slow = false;
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      await page.route((url) => !url.href.startsWith(origin), (route) => route.abort());
      await page.goto(origin + '/inicio.html', { waitUntil: 'load' });
      await page.waitForTimeout(2500);
      // No tablet o menu fica na gaveta: a troca é pedida direto ao roteador.
      const link = menu && page.locator(menu + '[href*="mensagens.html"]').first();
      if (link) await link.waitFor();
      slow = true;
      if (link) await link.click({ noWaitAfter: true });
      else await page.evaluate((address) => { window.DokeNavigate(address, { source: 'link' }); }, origin + '/mensagens.html');
      await page.waitForTimeout(300);
      const state = await page.evaluate((menu) => ({ path: location.pathname,
        current: [...document.querySelectorAll(menu + '[aria-current="page"]')].map((item) => item.getAttribute('href').split('?')[0].split('/').pop()) }), menu);
      assert.strictEqual(state.path, '/inicio.html', name + ': a página nova ainda não entrou');
      if (menu) assert.deepStrictEqual(state.current, ['mensagens.html'], name + ': o destino fica marcado no clique');
      const screen = () => page.evaluate(() => {
        const content = document.querySelector('.page > .page__content');
        const shown = [...content.children].filter((node) => node.getClientRects().length);
        const skeleton = content.querySelector('.doke-route-waiting');
        return { old: shown.filter((node) => node !== skeleton).length, cards: skeleton ? skeleton.children.length : 0,
          width: skeleton ? Math.round(skeleton.getBoundingClientRect().width) : 0,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      const waiting = await screen();
      assert.strictEqual(waiting.old, 0, name + ': a página antiga sai da tela');
      assert.ok(waiting.cards >= 3 && waiting.width > width / 2, name + ': o esqueleto ocupa o lugar dela: ' + JSON.stringify(waiting));
      assert.ok(waiting.overflow <= 0, name + ': sem rolagem para o lado');
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/esqueleto-' + width + '.png' });
      slow = false;
      await page.waitForFunction(() => location.pathname.endsWith('/mensagens.html') && !document.querySelector('.doke-route-waiting'), null, { timeout: 30000 });
      await page.close();
    }
    console.log('menu click feedback: ok');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections?.();
  }
})().catch((error) => { console.error(error); process.exit(1); });
