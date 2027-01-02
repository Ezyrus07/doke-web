'use strict';
// Lista da busca: cada busca recente em uma linha, só com a palavra e um × que apaga aquela. Nada repetido.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const KEY = /SEARCH_HISTORY_STORAGE_KEY = ['"]([^'"]+)['"]/.exec(fs.readFileSync(path.join(root, 'assets/js/pages/search-data.js'), 'utf8'))[1];

const read = (page) => page.evaluate((key) => {
  const list = [...document.querySelectorAll('.home-search-hero__dropdown')].find((node) => node.getClientRects().length);
  if (!list) return { aberta: false };
  const rows = [...list.querySelectorAll('.search-recent')].filter((node) => node.getClientRects().length);
  const first = [...list.querySelectorAll('.search-dropdown__section')].find((node) => node.getClientRects().length);
  return {
    aberta: true,
    linhas: rows.map((row) => row.textContent.replace(/\s+/g, ' ').trim()),
    colunas: new Set(rows.map((row) => Math.round(row.getBoundingClientRect().x))).size,
    apagar: rows.map((row) => row.querySelector('[data-remove-recent]')).filter((button) => button && button.getBoundingClientRect().width >= 44 && button.getBoundingClientRect().height >= 44).length,
    lupas: list.querySelectorAll('.search-chip svg').length,
    risco: first ? getComputedStyle(first).borderTopWidth : '',
    salvas: JSON.parse(localStorage.getItem(key) || '[]')
  };
}, KEY);

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]).slice(1) || 'inicio.html');
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const width of [1430, 820]) {
      for (const file of ['inicio.html', 'resultados.html']) {
        const context = await browser.newContext({ viewport: { width, height: 800 }, locale: 'pt-BR' });
        await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
        await context.addInitScript((key) => {
          if (!sessionStorage.getItem('semeado')) { localStorage.setItem(key, JSON.stringify(['pintura', 'limpeza'])); sessionStorage.setItem('semeado', '1'); }
        }, KEY);
        const page = await context.newPage();
        await page.goto(base + '/' + file);
        await page.waitForTimeout(3000);
        await page.evaluate(() => { document.querySelector('.doke-document-preloader')?.remove(); document.documentElement.removeAttribute('data-auth-guard'); document.body.style.visibility = 'visible'; });
        const at = width + ' ' + file;
        await page.locator('.home-search-hero__card input, .results-searchbar__card input').first().click();
        await page.waitForTimeout(400);
        let seen = await read(page);
        assert.deepEqual([seen.linhas, seen.colunas, seen.apagar, seen.lupas], [['pintura', 'limpeza'], 1, 2, 0], at + ' ' + JSON.stringify(seen));
        if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/recentes-' + width + '-' + file.split('.')[0] + '.png' });
        await page.locator('[data-remove-recent="pintura"]:visible').click();
        await page.waitForTimeout(300);
        seen = await read(page);
        assert.deepEqual([seen.aberta, seen.linhas, seen.salvas], [true, ['limpeza'], ['limpeza']], at + ' apaga só uma ' + JSON.stringify(seen));
        await page.locator('[data-remove-recent="limpeza"]:visible').click();
        await page.waitForTimeout(300);
        seen = await read(page);
        assert.deepEqual([seen.aberta, seen.linhas, seen.salvas, seen.risco], [true, [], [], '0px'], at + ' sem recentes ' + JSON.stringify(seen));
        await context.close();
      }
    }
    console.log('PASS lista da busca limpa');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
