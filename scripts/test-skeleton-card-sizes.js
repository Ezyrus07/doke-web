// O esqueleto de Comunidade e de Notificações tem a altura do cartão que vem depois.
const assert = require('node:assert'), fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml' };
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';
const CARDS = {
  comunidade: [
    ['.communities-hydration-skeleton__card', '<article class="community-continue-card doke-card doke-community-card"><img alt="" src="' + PIXEL + '"><div class="community-continue-card__content"><span class="community-pill doke-chip">Serviços</span><h3>Eletricistas de Salvador</h3><span class="community-activity">Criada por você · 12 membros</span></div><button class="community-open-button doke-btn" type="button">Abrir</button></article>'],
    ['[data-community-hydration-skeleton] .community-find', '<article class="community-find doke-card"><div class="community-find__cover"><span class="community-find__tag doke-chip">Serviços</span></div><div class="community-find__body"><h2>Pintores da Bahia</h2><p>Troca de dicas e indicações entre profissionais da região.</p><div class="community-find__footer"><span>12 membros</span><button class="doke-btn doke-btn--ghost doke-btn--sm">Ver</button><button class="doke-btn doke-btn--primary doke-btn--sm">Participar</button></div></div></article>'],
  ],
  notificacoes: [
    ['.notifications-hydration-state__row', '<article class="notification-card doke-card doke-notification-card"><div class="notification-card__icon doke-avatar">G</div><div class="notification-card__body"><h3 class="notification-card__title">Novo pedido recebido</h3><p class="notification-card__summary">@benedito pediu o seu serviço de pintura.</p><div class="notification-card__meta"><span>@benedito</span><time class="notification-card__time">há 2 h</time></div><button class="notification-card__primary doke-btn doke-btn--soft doke-btn--sm" type="button">Abrir</button></div></article>'],
  ],
};

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    let body = fs.readFileSync(file);
    // Sem scripts a página fica parada no esqueleto.
    if (file.endsWith('.html')) body = body.toString().replace(/<script[\s\S]*?<\/script>/g, '');
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    response.end(body);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const wrong = [];
  try {
    for (const width of [390, 760, 768, 820, 1280, 1366]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.route((url) => !url.href.startsWith(origin), (route) => route.abort());
      for (const [name, cards] of Object.entries(CARDS)) {
        await page.goto(origin + '/' + name + '.html', { waitUntil: 'load' });
        for (const [skeleton, html] of cards) {
          const [fake, real] = await page.evaluate(([selector, markup]) => {
            const node = document.querySelector(selector);
            const holder = document.createElement('div');
            holder.innerHTML = markup;
            const card = holder.firstChild;
            const before = node.getBoundingClientRect().height;
            node.parentElement.insertBefore(card, node);
            node.style.display = 'none';
            const after = card.getBoundingClientRect().height;
            card.remove();
            node.style.display = '';
            return [Math.round(before), Math.round(after)];
          }, [skeleton, html]);
          if (!real || Math.abs(fake - real) > 4) wrong.push(`${width} ${skeleton}: esqueleto ${fake}, cartão ${real}`);
        }
      }
      await page.close();
    }
    assert.deepStrictEqual(wrong, [], 'esqueleto com altura diferente do cartão');
    console.log('skeleton card sizes: ok');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections?.();
  }
})().catch((error) => { console.error(error); process.exit(1); });
