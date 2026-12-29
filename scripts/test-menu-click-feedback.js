// Ao clicar no menu, o destino é marcado na hora, mesmo com a página nova ainda chegando.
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
    for (const [name, width, menu] of [['computador', 1280, '.sidebar .nav-link'], ['celular', 390, '.doke-mobile-bottom-nav__item']]) {
      slow = false;
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      await page.route((url) => !url.href.startsWith(origin), (route) => route.abort());
      await page.goto(origin + '/inicio.html', { waitUntil: 'load' });
      await page.waitForTimeout(2500);
      const link = page.locator(menu + '[href*="mensagens.html"]').first();
      await link.waitFor();
      slow = true;
      await link.click({ noWaitAfter: true });
      await page.waitForTimeout(300);
      const state = await page.evaluate((menu) => ({ path: location.pathname,
        current: [...document.querySelectorAll(menu + '[aria-current="page"]')].map((item) => item.getAttribute('href').split('?')[0].split('/').pop()) }), menu);
      assert.strictEqual(state.path, '/inicio.html', name + ': a página nova ainda não entrou');
      assert.deepStrictEqual(state.current, ['mensagens.html'], name + ': o destino fica marcado no clique');
      await page.close();
    }
    console.log('menu click feedback: ok');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections?.();
  }
})().catch((error) => { console.error(error); process.exit(1); });
