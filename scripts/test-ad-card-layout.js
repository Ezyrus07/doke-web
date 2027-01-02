'use strict';
// Cartão de anúncio: foto em cima com a categoria, foto de quem faz sobre a borda, @ e nota, título, cidade, preço e botão.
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
            list.replaceChildren(window.Doke.publicServiceCard.create({ id: 'a1', title: 'Reparo e restauração de móveis em Salvador', providerUsername: 'profissionaldeteste', category: 'Reformas', city: 'Salvador', state: 'BA', rating: 4.9, reviewsCount: 8, price: 120, priceCents: 12000, priceType: 'fixed', image: photo, imageUrl: photo, images: [photo] }));
            list.firstElementChild.scrollIntoView({ block: 'center', inline: 'nearest' });
          }, selector);
          await page.waitForTimeout(500);
          const found = await page.evaluate(() => {
            const card = document.querySelector('.doke-ad-card');
            card.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
            const box = (node) => node && node.getBoundingClientRect();
            const q = (name) => card.querySelector('.doke-ad-card__' + name);
            const all = box(card), media = box(q('media')), avatar = box(q('avatar')), chip = box(q('chip'));
            const cta = q('cta'), ctaBox = box(cta), price = box(q('price'));
            return {
              card: [Math.round(all.width), Math.round(all.height)],
              media: [Math.round(media.width), Math.round(media.height), Math.round(media.top - all.top)],
              ratio: Math.round(media.height / media.width * 100),
              overlap: Boolean(avatar) && avatar.top < media.bottom && avatar.bottom > media.bottom && avatar.left - all.left < 30,
              chip: q('chip') && q('chip').textContent,
              chipOnPhoto: Boolean(chip) && chip.top - all.top < 30 && chip.left - all.left < 30,
              rating: q('rating') && q('rating').textContent,
              place: q('place') && q('place').textContent,
              button: [Math.round(ctaBox.width), Math.round(ctaBox.height), cta.textContent],
              shadow: getComputedStyle(cta).boxShadow,
              priceBeside: Boolean(price) && (ctaBox.left >= price.right || ctaBox.top >= price.bottom),
              clipped: Math.max(q('body').scrollHeight - q('body').clientHeight, Math.round(ctaBox.bottom - all.bottom), Math.round(ctaBox.right - all.right)),
              hit: ((now) => { const el = document.elementFromPoint(now.left + now.width / 2, now.top + now.height / 3); return el ? el.className || el.tagName : 'fora da tela ' + Math.round(now.top); })(q('media').getBoundingClientRect())
            };
          });
          // Sozinho numa coluna larga, como no perfil, o cartão não vira uma foto gigante.
          const wide = await page.evaluate(() => { const card = document.querySelector('.doke-ad-card'); const host = document.createElement('div'); host.style.cssText = 'inline-size:900px;display:grid'; document.body.append(host); host.append(card); const box = card.getBoundingClientRect(); return [Math.round(box.width), Math.round(box.height), Math.round(card.querySelector('.doke-ad-card__media').getBoundingClientRect().width)]; });
          try { assert.ok(wide[1] <= 520 && wide[2] >= wide[0] - 2, 'altura numa coluna larga'); } catch (error) { failures.push(url + ' ' + width + ': coluna larga ' + JSON.stringify(wide)); }
          const where = url + ' ' + width;
          try {
            if (url === 'resultados.html' && width <= 760) {
              assert.ok(found.media[0] < found.card[0] / 2 && found.card[1] <= 180, 'cartão deitado');
              assert.equal(found.hit, 'doke-ad-card__open', 'o cartão inteiro abre');
              await context.close();
              continue;
            }
            assert.ok(Math.abs(found.media[0] - found.card[0]) <= 2 && Math.abs(found.media[2]) <= 2, 'a foto vai de ponta a ponta, em cima');
            assert.ok(found.ratio >= 55 && found.ratio <= 75, 'proporção da foto');
            assert.ok(found.card[1] >= 330 && found.card[1] <= 520, 'altura do cartão');
            assert.ok(found.overlap, 'a foto de quem faz fica sobre a borda');
            assert.equal(found.chip, 'Reformas');
            assert.ok(found.chipOnPhoto, 'categoria em cima da foto');
            assert.equal(found.rating, '★ 4,9 (8)');
            assert.equal(found.place, 'Salvador, BA★ 4,9 (8)', 'estrelas ao lado da localização');
            assert.equal(found.button[2], 'Ver serviço');
            assert.ok(found.button[1] >= 44, 'botão fácil de tocar');
            assert.equal(found.shadow, 'none', 'botão azul sem sombra');
            assert.ok(found.priceBeside, 'preço e botão sem encostar');
            assert.ok(found.clipped <= 1, 'nada cortado');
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
