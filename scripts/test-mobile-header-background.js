'use strict';
// Celular: o cabeçalho tem a mesma cor do fundo da página, sem retângulo em volta.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { webkit, devices } = require('playwright');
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
  const browser = await webkit.launch();
  const wrong = [];
  let seen = 0;
  try {
    for (const file of ['perfil-profissional.html', 'perfil.html', 'resultados.html', 'novidades.html', 'ajuda.html']) {
      const context = await browser.newContext(devices['iPhone 13']);
      const page = await context.newPage();
      await page.route((target) => target.origin !== origin, (route) => route.abort());
      await page.route('**/assets/js/pages/**', (route) => route.abort());
      await page.route('**/assets/js/core/route-guard.js*', (route) => route.abort());
      await page.goto(origin + '/' + file, { waitUntil: 'load' });
      await page.waitForTimeout(900);
      const found = await page.evaluate(() => {
        const shell = document.querySelector('.doke-mobile-shell');
        if (!shell || !shell.getClientRects().length) return null;
        const probe = document.body.appendChild(document.createElement('i'));
        probe.style.color = 'var(--k-tint)';
        const tint = getComputedStyle(probe).color;
        probe.remove();
        const image = getComputedStyle(shell).backgroundImage;
        return { tint, colors: image.match(/rgba?\([^)]*\)/g) || [] };
      });
      if (found) {
        seen += 1;
        if (found.colors.some((color) => color !== found.tint)) wrong.push(file + ' ' + found.colors[0] + ' em vez de ' + found.tint);
      }
      await context.close();
    }
    assert(seen >= 3, 'cabeçalho encontrado em ' + seen + ' páginas');
    assert.deepEqual(wrong, []);
    console.log('PASS mobile header background');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
