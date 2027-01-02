'use strict';
// No celular, o botão do endereço no topo do Início abre a lista de endereços, logo abaixo dele.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const HOME = { id: 'casa', titulo: 'Casa', rua: 'Rua A', numero: '1', bairro: 'Centro', cidade: 'Salvador', uf: 'BA' };

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(ROOT, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
    await context.route((url) => !url.href.startsWith(origin), (route) => route.abort());
    await context.addInitScript((home) => {
      localStorage.setItem('doke.savedServiceLocations', JSON.stringify([home]));
      localStorage.setItem('doke.defaultServiceLocation', JSON.stringify(home));
    }, HOME);
    const page = await context.newPage();
    await page.goto(origin + '/inicio.html', { waitUntil: 'load' });
    const button = page.locator('[data-shell-location]');
    await button.waitFor();
    await page.evaluate(() => document.querySelectorAll('[data-doke-document-preloader]').forEach((node) => node.remove()));
    const menu = page.locator('[data-home-location-menu]');
    await button.tap();
    await page.waitForTimeout(300);
    assert.equal(await menu.isVisible(), true, 'o toque abre a lista de endereços');
    const [top, bottom] = [(await menu.boundingBox()).y, (await button.boundingBox()).y + (await button.boundingBox()).height];
    assert.ok(top >= bottom && top - bottom < 30, 'logo abaixo do botão');
    await button.tap();
    await page.waitForTimeout(300);
    assert.equal(await menu.isVisible(), false, 'tocar de novo fecha');
    // Em Resultados a localização fica nos filtros: o mesmo botão abre os filtros.
    await page.goto(origin + '/resultados.html', { waitUntil: 'load' });
    await button.waitFor();
    await page.waitForTimeout(1500);
    await page.evaluate(() => document.querySelectorAll('[data-doke-document-preloader]').forEach((node) => node.remove()));
    await button.tap();
    await page.locator('.results-location-group').waitFor({ state: 'visible', timeout: 5000 });
    console.log('Mobile header address: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
