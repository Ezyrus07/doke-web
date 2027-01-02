// Menu do celular: nome e iniciais da conta aparecem como texto, nunca como HTML.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      response.writeHead(404);
      return response.end();
    }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 393, height: 760 } });
    await context.route((url) => !url.href.startsWith(origin), (route) => route.abort());
    const page = await context.newPage();
    await page.goto(origin + '/inicio.html');
    await page.waitForFunction(() => window.DokeCanonicalDrawerSyncData);
    const menu = await page.evaluate(() => {
      window.Doke = window.Doke || {};
      window.Doke.session = Object.assign({}, window.Doke.session, {
        getCurrentUser: () => ({ id: 'u1', role: 'client', name: '<img/src=x> Silva', initials: '<b>' }),
      });
      window.DokeCanonicalDrawerEnsure();
      window.DokeCanonicalDrawerSyncData();
      const profile = document.querySelector('[data-mobile-drawer-authority="canonical"] .home-mobile-drawer__profile');
      return {
        injected: profile.querySelectorAll('img, b').length,
        name: profile.querySelector('strong').textContent,
        initials: profile.querySelector('.home-mobile-drawer__avatar').textContent,
      };
    });
    assert.deepStrictEqual(menu, { injected: 0, name: '<img/src=x>', initials: '<b>' });

    // Quem tem foto aparece com ela nos dois círculos: o do topo e o do menu.
    const photo = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>';
    await page.evaluate((url) => {
      window.Doke.session.getCurrentUser = () => ({ id: 'u1', role: 'client', name: 'Ana Silva', avatarUrl: url });
      document.dispatchEvent(new CustomEvent('doke:auth-session-change'));
    }, photo);
    for (const circle of ['.doke-mobile-shell__avatar', '[data-mobile-drawer-authority="canonical"] .home-mobile-drawer__avatar']) {
      assert.strictEqual(await page.evaluate((selector) => document.querySelector(selector)?.querySelector('img')?.getAttribute('src'), circle), photo, circle);
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log('PASS mobile drawer escape');
})().catch((error) => { console.error(error); process.exit(1); });
