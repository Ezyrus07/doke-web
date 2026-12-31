'use strict';
// Cartão de anúncio: a foto ocupa o cartão inteiro e um quadro branco por cima diz o essencial.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium, webkit, devices } = require('playwright');

const root = path.resolve(__dirname, '..');

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { response.statusCode = 404; return response.end(); }
    response.setHeader('content-type', { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' }[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const pages = {
    'inicio.html': '[data-home-list="featured-services"]',
    'resultados.html': '[data-results-grid]',
    'detalhe-anuncio.html': '[data-similar-ads-grid]'
  };
  const failures = [];
  try {
    for (const [engine, options] of [[webkit, devices['iPhone 13']], [chromium, { viewport: { width: 820, height: 1000 } }], [chromium, { viewport: { width: 1536, height: 800 } }], [webkit, devices['iPad (gen 7)']], [webkit, devices['iPad (gen 7) landscape']]]) {
      const browser = await engine.launch();
      const width = options.viewport.width;
      try {
        for (const [url, selector] of Object.entries(pages)) {
          const context = await browser.newContext(options);
          const page = await context.newPage();
          await page.route((target) => target.origin !== origin, (route) => route.abort());
          // Só o desenho: os scripts da página ficam de fora e o cartão vem do componente.
          await page.route('**/assets/js/pages/**', (route) => route.abort());
          await page.goto(origin + '/' + url, { waitUntil: 'load' });
          await page.locator('.doke-document-preloader').waitFor({ state: 'hidden', timeout: 20000 });
          await page.waitForTimeout(900);
          await page.evaluate(() => window.Doke && window.Doke.publicServiceCard ? null : new Promise((done) => {
            const script = document.createElement('script');
            script.src = 'assets/js/components/public-service-card.js';
            script.onload = done;
            document.head.append(script);
          }));
          await page.evaluate((target) => {
            document.querySelectorAll('.doke-ad-card').forEach((old) => old.remove());
            window.KontratServicePrice = window.KontratServicePrice || (() => 'R$ 120');
            const list = document.querySelector(target);
            for (let node = list; node && node !== document.body; node = node.parentElement) {
              node.hidden = false;
              node.removeAttribute('data-home-posts-empty');
              if (getComputedStyle(node).display === 'none') node.style.display = 'block';
            }
            const photo = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="1800"><rect width="600" height="1800" fill="#789"/></svg>');
            list.replaceChildren(window.Doke.publicServiceCard.create({ id: 'a1', title: 'Reparo e restauração de móveis em Salvador', providerUsername: 'profissionaldeteste', city: 'Salvador', state: 'BA', rating: 4.9, reviewsCount: 8, price: 120, priceCents: 12000, priceType: 'fixed', image: photo, imageUrl: photo, images: [photo] }));
            list.firstElementChild.scrollIntoView({ block: 'center', inline: 'nearest' });
          }, selector);
          await page.waitForTimeout(500);
          const found = await page.evaluate(() => {
            const card = document.querySelector('.doke-ad-card');
            card.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
            const box = (node) => node && node.getBoundingClientRect();
            const q = (name) => card.querySelector('.doke-ad-card__' + name);
            const all = box(card), media = box(q('media')), body = box(q('body')), rating = q('rating'), badge = box(rating);
            const cta = q('cta');
            return {
              card: [Math.round(all.width), Math.round(all.height)],
              media: [Math.round(media.width), Math.round(media.height)],
              inset: [body.left - all.left, all.right - body.right, all.bottom - body.bottom].map(Math.round),
              panel: getComputedStyle(q('body')).backgroundColor,
              panelShare: Math.round(body.height / all.height * 100),
              button: cta.getClientRects().length,
              rating: rating && rating.textContent,
              badgeOnPhoto: Boolean(badge) && badge.top - all.top < 30 && badge.left - all.left < 30 && badge.width < all.width / 2,
              place: q('place') && q('place').textContent,
              clipped: q('body').scrollHeight - q('body').clientHeight,
              hit: ((now) => { const el = document.elementFromPoint(now.left + now.width / 2, now.top + now.height / 4); return el ? el.className || el.tagName : 'fora da tela ' + Math.round(now.top); })(q('media').getBoundingClientRect())
            };
          });
          const where = url + ' ' + width;
          try {
            assert.ok(Math.abs(found.media[0] - found.card[0]) <= 2 && Math.abs(found.media[1] - found.card[1]) <= 2, 'a foto ocupa o cartão');
            assert.ok(found.card[1] >= 360 && found.card[1] <= 520, 'altura do cartão');
            assert.ok(found.inset.every((value) => value >= 8 && value <= 18), 'quadro afastado das bordas');
            assert.equal(found.panel, 'rgb(255, 255, 255)');
            assert.ok(found.panelShare <= 50, 'a foto continua sendo o principal');
            assert.equal(found.button, 0, 'sem botão');
            assert.equal(found.rating, '★ 4,9');
            assert.ok(found.badgeOnPhoto, 'nota em cima da foto');
            assert.equal(found.place, 'Salvador');
            assert.ok(found.clipped <= 1, 'nada cortado no quadro');
            assert.equal(found.hit, 'doke-ad-card__open', 'o cartão inteiro abre');
          } catch (error) { failures.push(where + ': ' + error.message.split('\n')[0] + ' ' + JSON.stringify(found)); }
          await context.close();
        }
      } finally { await browser.close(); }
    }
  } finally { server.close(); }
  assert.deepEqual(failures, []);
  console.log('PASS cartão de anúncio');
})().catch((error) => { console.error(error.actual || error); process.exit(1); });
