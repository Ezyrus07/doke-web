// Campo de escrever é cinza e sem contorno em toda página. Azul claro é só da busca; filtros seguem a caixa deles.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const pages = [...fs.readdirSync(root), ...fs.readdirSync(path.join(root, 'auth')).map((file) => 'auth/' + file)]
  .filter((file) => file.endsWith('.html') && !['index.html', 'doke-ui-standard.html'].includes(file));

(async () => {
  const browser = await chromium.launch();
  const wrong = [];
  let measured = 0;
  const worker = async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
    await page.route('**/*', (route) => {
      const { hostname, pathname } = new URL(route.request().url());
      const file = path.join(root, decodeURIComponent(pathname));
      if (hostname !== 'kontrat.test' || !/\.(css|html)$/.test(file) || !fs.existsSync(file)) return route.abort();
      return route.fulfill({ path: file, contentType: file.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8' });
    });
    for (let file; (file = pages.pop());) {
      await page.goto('http://kontrat.test/' + file);
      await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
      const fields = await page.evaluate(() => [...document.querySelectorAll('input, select, textarea')]
        .filter((field) => !['checkbox', 'radio', 'file', 'hidden', 'range', 'search', 'color', 'submit', 'button'].includes(field.type)
          && !/busca|search/i.test(field.className + field.id + (field.getAttribute('aria-label') || ''))
          && !field.closest('.more-filters, .results-filters, [class*="statement"], [class*="search"], [class*="comment-input"]') && field.className)
        .map((field) => {
          let box = field;
          while (box.parentElement && getComputedStyle(box).backgroundColor === 'rgba(0, 0, 0, 0)') box = box.parentElement;
          const look = getComputedStyle(box);
          const line = parseFloat(look.borderTopWidth) && !/, 0\)$/.test(look.borderTopColor) ? look.borderTopColor : '';
          return { name: field.id || field.name || field.className, color: look.backgroundColor, line };
        }));
      // Busca é azul claro no computador e no celular. A lupa do topo espera decisão de cor.
      for (const width of [1280, 820, 390]) {
        await page.setViewportSize({ width, height: 820 });
        // No celular a barra do aplicativo substitui a busca grande do Início e dos resultados.
        await page.evaluate((phone) => document.body.classList.toggle('doke-mobile-shell-mounted', phone), width === 390);
        const searches = await page.evaluate(() => [...document.querySelectorAll('input')]
          .filter((field) => (field.type === 'search' || /busca|search/i.test(field.className + field.id + (field.getAttribute('aria-label') || '')))
            && !['checkbox', 'radio', 'hidden'].includes(field.type) && !field.matches('.home-side-meta__search-input')
            && !(field.matches('#main-site-search, #results-page-search') && !field.getClientRects().length))
          .map((field) => {
            let box = field;
            while (box.parentElement && getComputedStyle(box).backgroundColor === 'rgba(0, 0, 0, 0)') box = box.parentElement;
            return { name: field.id || field.className, color: getComputedStyle(box).backgroundColor };
          }));
        measured += searches.length;
        searches.filter(({ color }) => color !== 'rgb(220, 233, 248)').forEach(({ name, color }) => wrong.push(`${file} ${width} busca ${name}: ${color}`));
      }
      await page.setViewportSize({ width: 1280, height: 820 });
      measured += fields.length;
      fields.filter(({ color, line }) => color !== 'rgb(236, 237, 242)' || line)
        .forEach(({ name, color, line }) => wrong.push(`${file} ${name}: ${color}${line ? ' contorno ' + line : ''}`));
    }
    await page.close();
  };
  try {
    await Promise.all([worker(), worker(), worker(), worker()]);
    assert.ok(measured > 150, 'mediu ' + measured);
    assert.deepStrictEqual(wrong, []);
    console.log(`Field colors: PASS (${measured} campos)`);
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
