'use strict';
// Início enxuto: uma fileira de trabalhos (fotos e vídeos), uma de comprar e alugar, cartão que abre inteiro.
// Vale no carregamento direto e voltando pela navegação interna.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium, webkit } = require('playwright');

const root = path.resolve(__dirname, '..');
const home = fs.readFileSync(path.join(root, 'inicio.html'), 'utf8');
for (const gone of ['home-search-hero__actions', 'short-videos', 'professional-showcase', 'data-products-mode']) {
  assert(!home.includes(gone), 'O início voltou a ter ' + gone);
}
assert(home.indexOf('class="home-search-hero ') < home.indexOf('data-home-pending'), 'O aviso vem abaixo da busca.');

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { response.statusCode = 404; return response.end(); }
    response.setHeader('content-type', { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' }[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const [engine, width] of [[chromium, 390], [webkit, 820], [chromium, 1366]]) {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: { width, height: 844 } });
        await page.route((url) => url.origin !== origin, (route) => route.abort());
        await page.goto(origin + '/inicio.html', { waitUntil: 'load' });
        await page.waitForTimeout(1500);
        // Sem servidor, monta um cartão e os trabalhos com os mesmos componentes do site.
        const look = () => page.evaluate(() => {
          const track = document.getElementById('home-publications-track');
          track.closest('section').hidden = false;
          track.closest('section').removeAttribute('data-home-posts-empty');
          const photo = document.createElement('article');
          photo.className = 'profile-portfolio-post';
          photo.innerHTML = '<button class="profile-portfolio-post__cover"></button>';
          const video = window.DokeHomeWorkers.card({ id: 'v', description: 'x', professional_id: 'p' }, [], new Map());
          track.replaceChildren(photo, video);
          const box = (node) => [Math.round(node.getBoundingClientRect().width), Math.round(node.getBoundingClientRect().height)];
          const list = document.querySelector('[data-home-list="featured-services"]');
          list.closest('section').hidden = false;
          list.hidden = false;
          list.replaceChildren(window.Doke.publicServiceCard.create({ id: 'a1', title: 'Pintura', providerUsername: 'ana' }, { simple: true }));
          const card = list.firstElementChild;
          card.scrollIntoView({ block: 'center', inline: 'nearest' });
          const rect = card.getBoundingClientRect();
          return {
            photo: box(photo), video: box(video), scroll: track.scrollLeft,
            href: card.querySelector('.doke-ad-card__open').getAttribute('href'),
            // Tocar em qualquer ponto do cartão cai no link.
            hit: document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)?.className,
            extras: card.querySelectorAll('.doke-ad-card__category, .doke-ad-card__price').length,
            button: card.querySelector('.doke-ad-card__cta')?.textContent,
            name: card.querySelector('.doke-ad-card__seller-name').offsetWidth,
            overflow: document.documentElement.scrollWidth - window.innerWidth
          };
        });
        const check = (found, when) => {
          assert.deepEqual(found.photo, found.video, when + ': foto e vídeo do mesmo tamanho');
          assert.equal(found.scroll, 0, when);
          assert.equal(found.href, 'detalhe-anuncio.html?id=a1');
          assert.equal(found.hit, 'doke-ad-card__open', when + ': o cartão inteiro abre');
          assert.equal(found.extras, 0, when);
          assert.equal(found.button, 'Ver serviço', when + ': o link do anúncio continua no cartão');
          assert(found.name > 20, when + ': o @ aparece inteiro');
          assert(found.overflow <= 0, when + ': sem rolagem para o lado');
        };
        check(await look(), 'direto');
        await page.evaluate(() => window.DokeNavigate('ajuda.html'));
        await page.waitForURL('**/ajuda.html');
        await page.waitForTimeout(800);
        await page.evaluate(() => window.DokeNavigate('inicio.html'));
        await page.waitForURL('**/inicio.html');
        await page.waitForTimeout(1500);
        check(await look(), 'voltando');
        console.log(engine.name(), width, 'PASS');
      } finally { await browser.close(); }
    }
  } finally { server.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
