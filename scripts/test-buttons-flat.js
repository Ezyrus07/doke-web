// Botões coloridos e o item marcado do menu têm cor lisa, sem degradê; os azuis, também sem sombra.
const assert = require('node:assert'), fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const PAGES = ['inicio', 'resultados', 'produtos', 'detalhe-anuncio', 'comunidade', 'mensagens', 'meu-perfil', 'configuracoes', 'ajuda', 'auth/login', 'auth/cadastro'];
// Botões que só aparecem com dados: montados na própria página para ler o estilo dela.
const SAMPLES = ['pro-card__cta', 'service-card__cta', 'doke-btn doke-btn--primary', 'doke-btn doke-btn--success', 'doke-button--primary',
  'order-card__button order-card__button--primary', 'ui-modal__button--primary', 'doke-modal__button--primary', 'button button--primary',
  'message-bubble__charge-pay doke-btn doke-btn--primary', 'message-bubble__charge-pay is-complete', 'message-bubble__charge-pay is-done'];

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const found = [];
  const shadows = [];
  try {
    for (const width of [390, 820, 1280]) for (const name of PAGES) {
      if (!fs.existsSync(path.join(root, name + '.html'))) continue;
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      await page.route((url) => !url.href.startsWith(origin), (route) => route.abort());
      await page.goto(origin + '/' + name + '.html', { waitUntil: 'load' });
      await page.waitForTimeout(1500);
      const bad = await page.evaluate((samples) => {
        for (const classes of samples) {
          const node = document.createElement('a');
          node.href = '#'; node.className = classes; node.textContent = 'Amostra'; node.dataset.sample = '1';
          document.body.appendChild(node);
        }
        return [...document.querySelectorAll('button, a[href], input[type="submit"], [role="button"], [data-sample]')]
          .filter((node) => /gradient/.test(getComputedStyle(node).backgroundImage))
          // Sombreado branco de superfície não é botão colorido.
          .filter((node) => (getComputedStyle(node).backgroundImage.match(/rgba?\([^)]+\)/g) || []).some((color) => {
            const [r, g, b, a = 1] = color.match(/[\d.]+/g).map(Number);
            return a > 0.8 && 0.2126 * r + 0.7152 * g + 0.0722 * b < 200;
          }))
          .map((node) => String(node.className).slice(0, 80) + ' ' + getComputedStyle(node).backgroundImage.slice(0, 60));
      }, SAMPLES);
      bad.forEach((item) => found.push(name + ' ' + width + ': ' + item));
      // Azul cheio: o canal azul domina e o fundo é escuro. Anel (sem desfoque) e sombra interna não contam.
      const shaded = await page.evaluate(() => [...document.querySelectorAll('button, a[href], input[type="submit"], [role="button"], [data-sample]')]
        .filter((node) => {
          const style = getComputedStyle(node);
          const [r, g, b, a = 1] = (style.backgroundColor.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number);
          if (!(a > 0.8 && b > r + 50 && b > g + 20 && 0.2126 * r + 0.7152 * g + 0.0722 * b < 150)) return false;
          return style.boxShadow.split(/,(?![^(]*\))/).some((shadow) => shadow !== 'none' && !shadow.includes('inset')
            && (shadow.replace(/rgba?\([^)]*\)|color\([^)]*\)/, '').match(/-?[\d.]+px/g) || []).map(parseFloat)[2] > 0);
        })
        .map((node) => String(node.className).slice(0, 80) + ' ' + getComputedStyle(node).boxShadow.slice(0, 60)));
      shaded.forEach((item) => shadows.push(name + ' ' + width + ': ' + item));
      await page.close();
    }
    assert.deepStrictEqual([...new Set(found)], [], 'há botão com degradê');
    assert.deepStrictEqual([...new Set(shadows)], [], 'há botão azul com sombra');
    console.log('buttons flat: ok');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections?.();
  }
})().catch((error) => { console.error(error); process.exit(1); });
