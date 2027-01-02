'use strict';
// Telas vazias têm a mesma cara: botão no tamanho padrão e nada de caixa dentro de caixa.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { response.statusCode = 404; return response.end(); }
    response.setHeader('content-type', { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' }[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const failures = [];
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      await page.route('**/assets/js/**', (route) => route.abort());
      await page.route((target) => target.origin !== origin, (route) => route.abort());
      await page.goto(origin + '/comunidade.html');
      const font = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.communities-empty-v2__button[data-community-code-trigger]')).fontSize));
      if (font < 14) failures.push(width + ': botão da comunidade vazia com letra de ' + font + 'px');
      await page.goto(origin + '/carteira.html');
      const boxes = await page.evaluate(() => [...document.querySelectorAll('.wallet-panel .wallet-empty-state')].map((node) => { const style = getComputedStyle(node); return style.borderTopWidth + ' ' + style.backgroundColor; }));
      assert.ok(boxes.length >= 2, 'a carteira tem os dois vazios');
      if (boxes.some((box) => box !== '0px rgba(0, 0, 0, 0)')) failures.push(width + ': caixa dentro de caixa na carteira ' + JSON.stringify(boxes));
      await page.close();
    }
  } finally { await browser.close(); server.close(); }
  assert.deepEqual(failures, []);
  console.log('PASS telas vazias no padrão');
})().catch((error) => { console.error(error.actual || error.message); process.exit(1); });
