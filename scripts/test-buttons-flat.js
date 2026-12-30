// Botões coloridos e o item marcado do menu têm cor lisa, sem degradê; os azuis, também sem sombra.
const assert = require('node:assert'), fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const PAGES = ['inicio', 'resultados', 'produtos', 'detalhe-anuncio', 'comunidade', 'mensagens', 'meu-perfil', 'configuracoes', 'ajuda', 'auth/login', 'auth/cadastro',
  'anunciar-servico', 'vender-produto', 'tornar-profissional', 'verificacao-profissional', 'carteira', 'pedidos'];
// Botões que só aparecem com dados: montados na própria página para ler o estilo dela.
const SAMPLES = ['pro-card__cta', 'service-card__cta', 'doke-btn doke-btn--primary', 'doke-btn doke-btn--success', 'doke-button--primary',
  'order-card__button order-card__button--primary', 'ui-modal__button--primary', 'doke-modal__button--primary', 'button button--primary',
  'message-bubble__charge-pay doke-btn doke-btn--primary', 'message-bubble__charge-pay is-complete', 'message-bubble__charge-pay is-done'];

// Primeiro as regras: alcança também as peças que o JavaScript monta e nenhuma tela mostra sem dados.
const sheets = new Set();
const visit = (file) => {
  if (sheets.has(file) || !fs.existsSync(file)) return;
  sheets.add(file);
  for (const [, link] of fs.readFileSync(file, 'utf8').matchAll(/@import\s+(?:url\()?["']([^"')?]+)/g)) visit(path.join(path.dirname(file), link));
};
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((item) => (item.isDirectory() ? walk(path.join(dir, item.name)) : path.join(dir, item.name)));
const sources = [...['', 'auth'].flatMap((dir) => fs.readdirSync(path.join(root, dir)).filter((file) => file.endsWith('.html')).map((file) => path.join(root, dir, file))),
  ...walk(path.join(root, 'assets/js')).filter((file) => file.endsWith('.js'))];
for (const file of sources) for (const [, link] of fs.readFileSync(file, 'utf8').matchAll(/(assets\/css\/[^"'`?]+\.css)/g)) visit(path.join(root, link));

const wrong = [];
for (const file of sheets) {
  const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/(btn|button|action|cta|submit)[\w-]*--primary|-primary-btn|__submit\b/.test(selector.replace(/:not\([^)]*\)/g, '')) || /::|:focus(?!.*:hover)/.test(selector)) continue;
    const shadow = (body.match(/(?:^|[;\s])box-shadow:\s*([^;]+)/) || [])[1] || 'none';
    const where = `${path.relative(root, file)} {${selector.trim().replace(/\s+/g, ' ').slice(0, 110)}}`;
    if (!/^none|focus|inset|^var\(--(shadow-action-primary|doke-overlay-action-shadow|doke-flat)/.test(shadow.trim())) wrong.push(`${where} sombra ${shadow.trim()}`);
    if (/background[\w-]*:[^;]*gradient\(/.test(body)) wrong.push(`${where} degradê`);
  }
}
const tokens = fs.readFileSync(path.join(root, 'assets/css/core/tokens.css'), 'utf8');
for (const name of ['shadow-action-primary', 'doke-overlay-action-shadow', 'doke-flat-control-shadow']) assert.match(tokens, new RegExp(`--${name}: none;`), name);
assert.ok(sheets.size > 300, 'leu ' + sheets.size);
assert.deepStrictEqual(wrong, []);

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
    const queue = [390, 820, 1280].flatMap((width) => PAGES.filter((name) => fs.existsSync(path.join(root, name + '.html'))).map((name) => [width, name]));
    const worker = async () => { for (let item; (item = queue.shift());) await check(...item); };
    const check = async (width, name) => {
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
    };
    await Promise.all([worker(), worker(), worker(), worker(), worker()]);
    assert.deepStrictEqual([...new Set(found)], [], 'há botão com degradê');
    assert.deepStrictEqual([...new Set(shadows)], [], 'há botão azul com sombra');
    console.log('buttons flat: ok');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections?.();
  }
})().catch((error) => { console.error(error); process.exit(1); });
