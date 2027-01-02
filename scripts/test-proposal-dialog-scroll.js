'use strict';
// Nova proposta no tablet e no celular: o botão Enviar fica na tela e o meio rola.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { webkit } = require('playwright');
const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

(async () => {
  const page$ = fs.readFileSync(path.join(root, 'assets/js/pages/mensagens.js'), 'utf8');
  assert.match(page$, /chargeModal\.querySelectorAll\("\[data-doke-select\]"\)\.forEach/,
    'todas as listas suspensas da janela usam o componente padrão, também na navegação interna');

  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await webkit.launch();
  try {
    for (const [width, height] of [[820, 600], [1180, 820], [820, 1180], [390, 660]]) {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
      await context.route((url) => !url.href.startsWith(origin), (route) => route.abort());
      const page = await context.newPage();
      // Só o desenho: os scripts da página ficam de fora e a janela é aberta como proposta.
      await page.route('**/assets/js/pages/**', (route) => route.abort());
      await page.goto(origin + '/mensagens.html');
      await page.waitForTimeout(2500);
      const found = await page.evaluate(() => {
        document.documentElement.removeAttribute('data-auth-route-decision');
        const dialog = document.querySelector('[data-charge-modal]');
        dialog.querySelectorAll('[data-proposal-field]').forEach((field) => { field.hidden = false; });
        dialog.querySelector('[data-charge-description-field]').hidden = true;
        dialog.showModal();
        const body = dialog.querySelector('.charge-modal__body');
        body.scrollTop = body.scrollHeight;
        const box = (selector) => dialog.querySelector(selector).getBoundingClientRect();
        return {
          submit: Math.round(box('[type=submit]').bottom),
          header: Math.round(box('.charge-modal__header').top),
          lastField: Math.round(box('[data-charge-installments-field]').bottom),
          footer: Math.round(box('.charge-modal__actions').top)
        };
      });
      const where = width + 'x' + height + ' ' + JSON.stringify(found);
      assert.ok(found.header >= 0, 'o título fica na tela: ' + where);
      assert.ok(found.submit <= height, 'o botão Enviar fica na tela: ' + where);
      assert.ok(found.lastField <= found.footer + 1, 'dá para rolar até o último campo: ' + where);
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log('PASS proposal dialog scroll');
})().catch((error) => { console.error(error.message); process.exit(1); });
