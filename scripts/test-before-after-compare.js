'use strict';
// Antes e depois: a mesma janela, com uma divisória que acompanha o dedo ou o mouse.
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
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const touch of [true, false]) {
      const context = await browser.newContext({ viewport: touch ? { width: 390, height: 780 } : { width: 1280, height: 800 }, hasTouch: touch });
      await context.route((url) => !url.href.startsWith(origin), (route) => route.abort());
      const page = await context.newPage();
      await page.goto(origin + '/inicio.html');
      await page.waitForFunction(() => window.DokePublicationModal && window.DokeCommentPanel);
      await page.evaluate(() => {
        window.DokePublicationModal.open({ id: 'p1', description: 'Sala', photo: '/assets/img/kontrat-logo-lockup.png',
          photos: ['/assets/img/kontrat-logo-lockup.png', '/assets/img/kontrat-logo-lockup.png'], before_after: true }, { ownerId: 'x' });
      });
      const compare = page.locator('.doke-publication-modal__compare');
      await compare.waitFor();
      const cut = () => compare.evaluate((node) => parseFloat(node.style.getPropertyValue('--cut')));
      assert.strictEqual(await cut(), 50, 'abre mostrando metade de cada');
      const box = await compare.boundingBox();
      const y = box.y + box.height / 2;
      if (touch) await page.touchscreen.tap(box.x + box.width * 0.8, y);
      else await page.mouse.move(box.x + box.width * 0.8, y);
      assert.ok(Math.abs(await cut() - 80) <= 3, 'a divisória acompanha o ' + (touch ? 'dedo' : 'mouse'));
      // Para quem não arrasta, um toque mostra uma foto inteira.
      await page.getByRole('button', { name: 'Antes', exact: true }).click();
      assert.strictEqual(await cut(), 100);
      await page.getByRole('button', { name: 'Depois', exact: true }).click();
      assert.strictEqual(await cut(), 0);
      await context.close();
    }
    console.log('Before after compare: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
