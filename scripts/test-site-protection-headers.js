// O site publicado não abre dentro de outro site, e as próprias páginas continuam abrindo com as regras ligadas.
const assert = require('node:assert'), fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
const everywhere = (config.headers || []).find((entry) => entry.source === '/(.*)' && !entry.has);
assert.ok(everywhere, 'vercel.json protege todas as páginas');
const headers = Object.fromEntries(everywhere.headers.map(({ key, value }) => [key, value]));
assert.strictEqual(headers['X-Content-Type-Options'], 'nosniff');
assert.strictEqual(headers['Referrer-Policy'], 'strict-origin-when-cross-origin');
// O áudio do Mensagens e da comunidade precisa do microfone.
assert.match(headers['Permissions-Policy'], /microphone=\(self\)/);

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const listen = (handler) => new Promise((resolve) => { const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server)); });

(async () => {
  const site = await listen((request, response) => {
    const file = path.join(root, decodeURIComponent(new URL(request.url, 'http://x').pathname));
    if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { response.writeHead(404).end(); return; }
    response.writeHead(200, { ...headers, 'Content-Type': types[path.extname(file)] || 'application/octet-stream' }).end(fs.readFileSync(file));
  });
  const address = 'http://127.0.0.1:' + site.address().port;
  // localhost e 127.0.0.1 são sites diferentes para o navegador.
  const other = await listen((request, response) => response.writeHead(200, { 'Content-Type': 'text/html' }).end('<iframe src="' + address + '/auth/login.html"></iframe>'));
  const browser = await chromium.launch();
  try {
    const stranger = await browser.newPage();
    await stranger.goto('http://localhost:' + other.address().port).catch(() => stranger.goto('http://127.0.0.1:' + other.address().port));
    await stranger.waitForTimeout(800);
    const inside = stranger.frames().find((frame) => frame !== stranger.mainFrame());
    assert.strictEqual(await inside.locator('form').count(), 0, 'a tela de entrar não abre dentro de outro site');

    for (const name of ['inicio.html', 'auth/login.html', 'mensagens.html', 'pedidos.html']) {
      const page = await browser.newPage(), refused = [];
      page.on('console', (message) => { if (/Content Security Policy|Permissions policy|MIME type/i.test(message.text())) refused.push(message.text()); });
      await page.goto(address + '/' + name, { waitUntil: 'load' });
      await page.waitForTimeout(500);
      assert.deepStrictEqual(refused, [], name + ' funciona com as regras');
      await page.close();
    }
  } finally { await browser.close(); site.close(); other.close(); }
  console.log('Site protection headers: PASS');
  process.exit(0);
})().catch((error) => { console.error(error); process.exit(1); });
