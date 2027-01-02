'use strict';
// Celular: nos Resultados o cartão de serviço fica deitado e baixo, com tudo dentro dele.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' };
const PHOTO = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22800%22 height=%22600%22%3E%3Crect width=%22800%22 height=%22600%22 fill=%22%23999%22/%3E%3C/svg%3E';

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
    for (const width of [360, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: true });
      await page.route((url) => !url.href.startsWith(base), (route) => route.abort());
      await page.goto(base + '/resultados.html?category=Pintura');
      await page.waitForFunction(() => window.Doke?.publicServiceCard);
      await page.waitForTimeout(1500);
      const card = await page.evaluate((photo) => {
        document.querySelector('.doke-document-preloader')?.remove();
        const layout = document.querySelector('[data-results-layout]');
        layout.hidden = false;
        layout.dataset.resultsMode = 'services';
        for (const node of document.querySelectorAll('[data-state-error], [data-state-empty], .results-hydration-skeleton')) node.hidden = true;
        const grid = [...layout.querySelectorAll('.results-grid')].find((item) => !item.closest('.results-loading'));
        for (let n = grid; n !== layout; n = n.parentElement) n.hidden = false;
        const node = window.Doke.publicServiceCard.create({ id: '11111111-1111-4111-8111-111111111111', title: 'Limpeza Residencial Completa para Casas, Apartamentos e Escritórios', category: 'Limpeza', providerUsername: 'gabriel', city: 'Salvador', state: 'BA', images: [photo], rating: 4.8, reviewsCount: 4, price: 150 });
        grid.replaceChildren(node);
        const box = (selector) => (selector ? node.querySelector(selector) : node).getBoundingClientRect();
        const whole = box(), media = box('.doke-ad-card__media'), body = box('.doke-ad-card__body');
        const inside = [...node.querySelectorAll('.doke-ad-card__title, .doke-ad-card__seller-name, .doke-ad-card__place, .doke-ad-card__price, .doke-ad-card__favorite')]
          .filter((item) => { const r = item.getBoundingClientRect(); return !r.height || r.top < whole.top - 1 || r.bottom > whole.bottom + 1 || r.right > whole.right + 1; })
          .map((item) => item.className);
        const name = node.querySelector('.doke-ad-card__seller-name'), price = box('.doke-ad-card__price'), text = box('.doke-ad-card__title');
        return { cut: name.scrollWidth > name.clientWidth + 1, priceAt: Math.round(price.left - text.left), height: Math.round(whole.height), beside: body.left >= media.right - 1, media: Math.round(media.width), inside };
      }, PHOTO);
      await page.screenshot({ path: process.env.SHOT ? process.env.SHOT + width + '.png' : undefined });
      assert.ok(card.beside, width + ': o texto fica ao lado da foto');
      assert.ok(card.height <= 180, width + ': cartão baixo, mediu ' + card.height);
      assert.ok(card.media >= 110, width + ': a foto continua visível, mediu ' + card.media);
      assert.ok(!card.cut, width + ': o @ aparece inteiro');
      assert.ok(Math.abs(card.priceAt) <= 2, width + ': preço alinhado ao título, ' + card.priceAt);
      assert.deepEqual(card.inside, [], width + ': tudo dentro do cartão');
      await page.close();
    }
    console.log('PASS cartão deitado nos Resultados');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message || error); process.exit(1); });
