// O carrinho aparece no topo só quando há item, é de quem está na conta e abre o carrinho.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };
const html = fs.readFileSync(path.join(root, 'produtos.html'), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '')
  .replace(/<section class="doke-document-preloader"[\s\S]*?<\/section>/, '');

(async () => {
  const server = http.createServer((request, response) => {
    const url = decodeURIComponent(request.url.split('?')[0]);
    if (url === '/produtos.html') { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return response.end(html); }
    const file = path.join(root, url);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const width of [1280, 768, 390]) {
      const tab = await browser.newPage({ viewport: { width, height: 800 } });
      await tab.route((u) => !u.href.startsWith(origin), (route) => route.abort());
      await tab.goto(origin + '/produtos.html');
      await tab.evaluate(() => {
        window.viewer = 'eu';
        window.items = 0;
        window.Doke = { session: { getCurrentUser: () => (window.viewer ? { id: window.viewer } : null) } };
        window.DokeSupabase = { getClient: () => ({
          auth: { getSession: async () => ({ data: { session: window.viewer ? { user: { id: window.viewer } } : null } }) },
          from: () => ({ select: async () => (window.broken ? { error: { message: 'x' } } : { count: window.items, error: null }) })
        }) };
      });
      await tab.addScriptTag({ url: origin + '/assets/js/core/app.js' });
      const cart = tab.locator('[data-header-cart]');
      const change = (patch) => tab.evaluate((next) => { Object.assign(window, next); document.dispatchEvent(new CustomEvent('doke:cart-changed')); }, patch);
      await tab.waitForTimeout(200);
      assert.equal(await cart.count(), 0, 'vazio: sem botão');
      await change({ items: 2 });
      await cart.waitFor();
      assert.equal(await cart.getAttribute('aria-label'), 'Carrinho: 2 itens');
      assert.equal(await cart.innerText(), '2');
      const box = await cart.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width, 'dentro da tela em ' + width);
      if (process.env.SHOTS) await tab.screenshot({ path: process.env.SHOTS + '/carrinho-' + width + '.png', clip: { x: 0, y: 0, width, height: 120 } });
      // Se a consulta falhar, o botão continua com o que se sabia.
      await change({ broken: true });
      await tab.waitForTimeout(100);
      assert.equal(await cart.count(), 1);
      // Outra conta não vê o carrinho de quem saiu.
      await change({ viewer: 'outra' });
      await tab.waitForTimeout(100);
      assert.equal(await cart.count(), 0, 'outra conta');
      await change({ viewer: 'eu', broken: false, items: 1 });
      await cart.waitFor();
      assert.equal(await cart.getAttribute('aria-label'), 'Carrinho: 1 item');
      await change({ items: 0 });
      await tab.waitForTimeout(100);
      assert.equal(await cart.count(), 0, 'esvaziou: some');
      // O topo do celular ganha o mesmo botão, antes do sino.
      await tab.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div data-shell-context-actions><a class="doke-mobile-shell__notification" href="notificacoes.html"></a></div>'));
      await change({ items: 3 });
      await tab.locator('[data-shell-context-actions] [data-header-cart]').waitFor({ state: 'attached' });
      assert.equal(await tab.locator('[data-shell-context-actions] > :first-child').getAttribute('href'), 'produtos.html?ver=carrinho');
      // O site troca a própria navegação ao carregar.
      await tab.evaluate(() => { window.DokeNavigate = (url) => { window.destino = url; }; });
      await change({ items: 1 });
      await cart.first().waitFor();
      await tab.locator('[data-header-slot="actions"] [data-header-cart]').click();
      await tab.waitForTimeout(300);
      const destino = await tab.evaluate(() => window.destino || location.href);
      assert.match(destino, /produtos\.html\?ver=carrinho$/);
      await tab.close();
    }
    console.log('Header cart: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
