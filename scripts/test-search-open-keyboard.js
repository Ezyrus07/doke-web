'use strict';
// Busca aberta no iPhone: quando o teclado empurra a página, ela volta e a tela de busca continua colada no campo.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'pt-BR' });
    await context.route((url) => !url.href.startsWith(base), (route) => route.abort());
    const page = await context.newPage();
    await page.goto(base + '/inicio.html');
    await page.waitForSelector('#doke-shell-search-input', { timeout: 15000 });
    await page.waitForTimeout(2500);
    await page.tap('#doke-shell-search-input');
    await page.waitForSelector('[data-search-panel]');
    const gap = () => page.evaluate(() => Math.round(document.querySelector('[data-search-panel]').getBoundingClientRect().top
      - document.querySelector('form[data-shell-search]').getBoundingClientRect().bottom));
    assert.equal(await gap(), 0, 'a tela de busca começa onde o campo termina');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('form[data-shell-search]')).outlineStyle), 'none', 'sem contorno escuro no toque');

    // O que o iPhone faz ao abrir o teclado: rola a página mesmo travada, para "mostrar" o campo.
    await page.evaluate(() => {
      document.documentElement.style.overflow = 'visible';
      document.body.style.overflow = 'visible';
      document.body.style.minHeight = '3000px';
      window.scrollTo(0, 60);
    });
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => window.scrollY), 0, 'a página volta para o lugar');
    assert.equal(await gap(), 0, 'sem faixa da página aparecendo no meio');

    // O campo muda de lugar com o teclado aberto: a tela acompanha.
    await page.evaluate(() => {
      document.querySelector('form[data-shell-search]').style.position = 'relative';
      document.querySelector('form[data-shell-search]').style.top = '-30px';
      window.visualViewport.dispatchEvent(new Event('resize'));
    });
    await page.waitForTimeout(400);
    assert.equal(await gap(), 0, 'a tela acompanha o campo');
    console.log('PASS search open keyboard');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
