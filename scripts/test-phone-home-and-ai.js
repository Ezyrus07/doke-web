'use strict';
// Celular: Início mais junto, estrela da IA igual nas duas telas, resposta da IA sem corte e foto de carregamento reta.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(ROOT, 'scripts/test-store-search.js'), 'utf8').replace(/\r\n/g, '\n');
const head = source.slice(source.indexOf('const settings ='), source.indexOf('\n(async () => {'));
const { store, ME } = new Function('fs', 'path', 'ROOT', head + '\nreturn { store, ME };')(fs, path, ROOT);
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.webp': 'image/webp' };

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(ROOT, decodeURIComponent(request.url.split('?')[0]).slice(1));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true });
    await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await context.addInitScript(store, { me: ME, logged: true });
    const page = await context.newPage();
    const go = async (url, ready) => {
      await page.goto(base + url);
      await page.waitForSelector(ready, { state: 'attached' });
      await page.evaluate(() => document.querySelector('.doke-document-preloader')?.remove());
    };

    await go('/inicio.html', '.home-publications');
    const spacing = await page.evaluate(() => {
      const publications = document.querySelector('.home-publications');
      publications.hidden = false;
      publications.removeAttribute('data-home-posts-empty');
      const header = publications.querySelector('.home-section-header');
      return [parseFloat(getComputedStyle(publications.parentElement).rowGap),
        parseFloat(getComputedStyle(publications).rowGap) + parseFloat(getComputedStyle(header).marginBottom)];
    });
    assert.ok(spacing[0] <= 12, 'entre as seções: ' + spacing[0]);
    assert.equal(spacing[1], 0, 'o título fica junto do conteúdo');

    await go('/produtos.html', '[data-store-search]');
    await page.locator('[data-store-search]').click();
    await page.locator('[data-search-guide-open]:visible').first().click();
    const star = await page.locator('.store__search [data-search-guide-open]').evaluate((node) => getComputedStyle(node).backgroundColor);
    assert.equal(star, 'rgba(0, 0, 0, 0)', 'estrela sem fundo, como no Início');

    await go('/produtos.html', '[data-store-search]');
    const photo = await page.evaluate(() => new Promise((done) => {
      // Depois de trocar de página, o estilo geral dos esqueletos entra por último.
      const late = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'assets/css/components/states/page-hydration-skeleton.css' });
      late.onload = async () => {
        const html = await (await fetch('produtos.html')).text();
        const node = new DOMParser().parseFromString(html, 'text/html').querySelector('.store-skeleton__card');
        const card = document.body.appendChild(document.importNode(node, true));
        done(getComputedStyle(card.querySelector('.store-skeleton__photo')).borderTopLeftRadius);
      };
      document.head.append(late);
    }));
    assert.equal(photo, '0px', 'foto reta no carregamento: ' + photo);

    await page.evaluate(() => window.sessionStorage.setItem('kontrat.ai.text', 'Meu chuveiro quebrou'));
    await go('/ia.html', '.ai-page');
    assert.ok(await page.evaluate(() => document.body.getBoundingClientRect().height >= window.innerHeight), 'a página da IA ocupa a tela inteira');
    console.log('PASS Início, estrela, carregamento e IA no celular');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message || error); process.exit(1); });
