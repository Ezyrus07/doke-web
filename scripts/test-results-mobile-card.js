'use strict';
// Resultados no celular: cartão deitado, sem passar da tela, e esqueleto do mesmo tamanho.
// Cartões de exemplo na página real; nada sai deste computador. SHOTS=<pasta> guarda as imagens.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };

const SERVICES = [
  { id: '1', title: 'Limpeza residencial completa com produtos inclusos', category: 'Limpeza', providerName: 'Gabriel', location: 'Centro, São Paulo', priceLabel: 'A partir de R$ 120' },
  { id: '2', title: 'Pintura', category: 'Reformas', providerName: 'Carlos', location: 'Jardim das Flores, São Bernardo do Campo', priceLabel: 'Sob orçamento' },
  { id: '3', title: 'Instalação de ar-condicionado', category: 'Elétrica', providerName: 'Ana', location: 'Santo André', priceLabel: 'R$ 250' }
];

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
    await page.goto(base + '/resultados.html');
    await page.waitForTimeout(4000);
    const show = (skeleton) => page.evaluate((waiting) => {
      const host = document.querySelector('[data-page-hydration]');
      if (host) {
        host.dataset.pageHydration = waiting ? 'hydrating' : 'ready';
        host.dataset.pageHydrationSkeleton = waiting ? 'on' : 'off';
      }
      for (const error of document.querySelectorAll('[data-state-error], [data-state-empty]')) error.hidden = true;
      const layout = document.querySelector('[data-results-layout]');
      layout.hidden = waiting;
      layout.dataset.resultsState = 'ready';
      document.querySelector('[data-results-hydration-skeleton]').hidden = !waiting;
    }, skeleton);
    await show(false);
    await page.evaluate((services) => {
      const grid = document.querySelector('[data-results-grid]');
      grid.hidden = false;
      grid.innerHTML = '';
      services.forEach((item) => grid.appendChild(window.Doke.publicServiceCard.create(item, { searchResult: true })));
    }, SERVICES);
    const measure = (scope) => page.evaluate((selector) => [...document.querySelectorAll(selector)].map((card) => {
      const box = card.getBoundingClientRect();
      const media = card.querySelector('.doke-ad-card__media').getBoundingClientRect();
      const body = card.querySelector('.doke-ad-card__body').getBoundingClientRect();
      return { height: Math.round(box.height), right: Math.round(box.right), side: media.right <= body.left + 1, media: Math.round(media.width) };
    }), scope);
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/resultados-cartoes.png' });
    const cards = await measure('[data-results-grid] > article');
    assert.equal(cards.length, 3);
    for (const card of cards) {
      assert(card.side, 'a foto fica ao lado do texto');
      assert(card.height <= 232, 'cartão baixo: ' + card.height);
      assert(card.right <= 390, 'não passa da tela');
      assert(card.media >= 110 && card.media <= 114, 'largura da foto: ' + card.media);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);

    await show(true);
    await page.waitForTimeout(300);
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/resultados-esqueleto.png' });
    const skeleton = await measure('[data-results-hydration-skeleton] article');
    assert(skeleton.length > 0);
    for (const card of skeleton) {
      assert(card.side, 'o esqueleto também é deitado');
      assert(Math.abs(card.height - cards[1].height) <= 16, 'mesma altura: ' + card.height + ' x ' + cards[1].height);
    }
    console.log('PASS results mobile card');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
