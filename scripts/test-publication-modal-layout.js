// Publicação aberta: ✕ no cabeçalho e, com os comentários, sem faixa sobrando ao lado.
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
    for (const [width, height] of [[393, 760], [1280, 800]]) {
      const context = await browser.newContext({ viewport: { width, height } });
      await context.route((url) => !url.href.startsWith(origin), (route) => route.abort());
      const page = await context.newPage();
      await page.goto(origin + '/inicio.html');
      await page.waitForFunction(() => window.DokePublicationModal && window.DokeCommentPanel);
      await page.evaluate(() => {
        window.DokePublicationModal.open({ id: 'p1', description: 'Sala pintada', photo: '/assets/img/kontrat-logo-lockup.png' }, { ownerId: 'x' });
      });
      // Quem publicou fica no topo, e a janela abre sem o ✕ marcado.
      assert.deepStrictEqual(await page.evaluate(() => [Boolean(document.querySelector('.doke-publication-modal__head .doke-publication-modal__author')),
        document.activeElement.classList.contains('doke-publication-modal__close')]), [true, false]);
      await page.click('.doke-publication-modal__open-comments');
      const box = await page.evaluate(() => {
        const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
        const head = rect('.doke-publication-modal__head');
        return {
          dialog: rect('.doke-publication-modal').width,
          close: rect('.doke-publication-modal__head .doke-publication-modal__close').bottom <= head.bottom,
          photoBelow: rect('.doke-publication-modal__media > img').top >= head.bottom - 1
        };
      });
      assert.deepStrictEqual(box, { dialog: width < 760 ? width : 960, close: true, photoBelow: true });
      await context.close();
    }
    console.log('Publication modal layout: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
