'use strict';
// No iPhone, abrir o teclado muda só a altura da tela. A busca aberta não pode se desmontar com isso.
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
  try {
    const context = await browser.newContext(devices['iPhone 13 Pro Max']);
    const page = await context.newPage();
    await page.route((target) => target.origin !== origin, (route) => route.abort());
    await page.goto(origin + '/inicio.html', { waitUntil: 'load' });
    await page.locator('.doke-document-preloader').waitFor({ state: 'hidden', timeout: 20000 });
    await page.locator('#doke-shell-search-input').click();
    await page.locator('[data-search-panel]').waitFor();
    await page.keyboard.type('pintor');
    const look = () => page.evaluate(() => {
      const form = document.querySelector('form[data-shell-search]');
      const input = form.querySelector('input');
      return {
        back: !!form.querySelector('[data-search-panel-close]')?.checkVisibility(),
        width: Math.round(input.getBoundingClientRect().width),
        value: input.value,
        focused: document.activeElement === input
      };
    });
    const before = await look();
    assert.ok(before.back && before.width > 180, 'busca aberta: ' + JSON.stringify(before));
    const size = page.viewportSize();
    await page.setViewportSize({ width: size.width, height: 400 });
    await page.waitForTimeout(500);
    const after = await look();
    assert.ok(after.back && after.width > 180, 'o campo continua inteiro: ' + JSON.stringify(after));
    assert.equal(after.value, 'pintor', 'o que foi digitado continua');
    assert.ok(after.focused, 'o teclado não fecha sozinho');
    // Mudança de largura ainda remonta o cabeçalho.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(500);
    assert.equal((await look()).back, true, 'depois de mudar a largura a busca continua com o botão de voltar');
    console.log('PASS busca no celular com o teclado aberto');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message); process.exit(1); });
