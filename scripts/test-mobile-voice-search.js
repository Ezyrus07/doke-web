// Busca por voz do topo no celular: resultado, microfone negado e navegador sem o recurso.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

(async () => {
  const server = http.createServer((request, response) => {
    const name = decodeURIComponent(request.url.split('?')[0]);
    const file = path.join(root, name === '/' ? 'inicio.html' : name);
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

  async function open(mode) {
    const context = await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });
    await context.route((url) => !url.href.startsWith(origin), (route) => route.abort());
    await context.addInitScript((current) => {
      window.toasts = [];
      const Fake = class {
        start() {
          setTimeout(() => {
            if (current === 'denied') this.onerror({ error: 'not-allowed' });
            else this.onresult({ results: [[{ transcript: 'pintor.' }]] });
            this.onend();
          }, 100);
        }
        stop() {}
      };
      window.SpeechRecognition = window.webkitSpeechRecognition = current === 'missing' ? undefined : Fake;
    }, mode);
    const page = await context.newPage();
    await page.goto(origin + '/inicio.html');
    await page.waitForSelector('.doke-mobile-shell__input');
    return { context, page };
  }

  try {
    const heard = await open('heard');
    await heard.page.click('[data-shell-voice]');
    await heard.page.waitForURL(/resultados\.html\?q=pintor$/);
    await heard.context.close();

    const denied = await open('denied');
    await denied.page.evaluate(() => { window.DokeToast = { error: (text) => window.toasts.push(text) }; });
    await denied.page.click('[data-shell-voice]');
    await denied.page.waitForFunction(() => window.toasts.length === 1);
    assert.match((await denied.page.evaluate(() => window.toasts))[0], /Permita o uso do microfone/);
    assert.equal(await denied.page.getAttribute('[data-shell-voice]', 'aria-pressed'), 'false');
    await denied.context.close();

    const missing = await open('missing');
    assert.equal(await missing.page.locator('[data-shell-voice]').count(), 0);
    await missing.context.close();

    console.log('Mobile voice search: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
