// Parado no Início, quem entrou já recebe os estilos dos destinos do menu: o clique abre a página sem esperar.
const assert = require('node:assert'), fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const fake = (user) => "window.DokeSupabase={getClient:()=>({auth:{getSession:async()=>({data:{session:" + (user ? "{user:{id:'eu'}}" : 'null') + "}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}})};";

(async () => {
  let slow = false;
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    setTimeout(() => {
      response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'max-age=600' });
      fs.createReadStream(file).pipe(response);
    }, slow ? 2000 : 0);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const open = async (user, saveData) => {
    slow = false;
    const page = await browser.newPage({ viewport: { width: 1280, height: 844 } });
    await page.route((url) => !url.href.startsWith(origin), (route) => route.abort());
    await page.route('**/assets/js/core/supabase-config.js*', (route) => route.fulfill({ contentType: 'text/javascript', body: fake(user) }));
    if (saveData) await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }));
    await page.goto(origin + '/inicio.html', { waitUntil: 'load' });
    await page.waitForTimeout(6000);
    return page;
  };
  const waiting = (page) => page.evaluate(() => [...document.querySelectorAll('link[data-doke-route-style-pending]')].map((link) => link.getAttribute('href').split('?')[0]));
  try {
    let page = await open(true);
    const early = await waiting(page);
    for (const part of ['pedidos-foundation.css', 'messaging-foundation.css', 'produtos-foundation.css', 'comunidade-foundation.css', 'notificacoes-foundation.css']) assert.ok(early.some((href) => href.includes(part)), 'adiantado: ' + part);
    slow = true;
    const took = await page.evaluate(async (address) => {
      const log = window.__dokeRouteTransitions;
      log.length = 0;
      const start = performance.now();
      window.DokeNavigate(address, { source: 'link' });
      await new Promise((done) => setTimeout(done, 1500));
      const commit = log.find((entry) => /commit/.test(entry.state));
      return commit ? commit.at - start : null;
    }, origin + '/mensagens.html');
    // A página em si ainda é buscada de novo só se não estiver guardada; com os estilos prontos, abre já.
    assert.ok(took !== null && took < 800, 'a página aparece logo: ' + took);
    await page.close();

    for (const [name, user, saveData] of [['visitante', false, false], ['economia de dados', true, true]]) {
      page = await open(user, saveData);
      assert.deepStrictEqual(await waiting(page), [], name + ': nada é baixado adiantado');
      await page.close();
    }
    console.log('menu warm up: ok');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections?.();
  }
})().catch((error) => { console.error(error); process.exit(1); });
