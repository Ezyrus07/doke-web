'use strict';
// Resultados no celular: contador sem risco em cima e filtro ativo encostado à esquerda, sem mancha atrás.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };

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
    await page.goto(base + '/resultados.html?category=Pintura');
    await page.waitForSelector('.results-active-chip-groups', { state: 'attached', timeout: 15000 });
    await page.waitForTimeout(1500);
    const found = await page.evaluate(() => {
      document.querySelector('[data-results-layout]').hidden = false;
      for (const node of document.querySelectorAll('[data-state-error], [data-state-empty]')) node.hidden = true;
      const chips = document.querySelector('[data-results-active-chips]');
      chips.hidden = false;
      const groups = chips.querySelector('.results-active-chip-groups');
      const chip = chips.querySelector('.results-active-chip--removable');
      return {
        counterLine: getComputedStyle(document.querySelector('[data-results-layout] .results-summary__stats')).borderTopWidth,
        halo: getComputedStyle(groups).backgroundColor,
        offset: Math.round(chip.getBoundingClientRect().left - chips.getBoundingClientRect().left),
        label: chips.querySelector('.results-active-chip-group__label').getBoundingClientRect().width,
        chip: chip.getBoundingClientRect().height,
        above: Math.round(chip.getBoundingClientRect().top - document.querySelector('[data-results-layout] .results-summary__stats').getBoundingClientRect().bottom),
        below: parseFloat(getComputedStyle(chips).marginBottom) + parseFloat(getComputedStyle(chips).paddingBottom) + parseFloat(getComputedStyle(chips.parentElement).rowGap)
      };
    });
    assert.equal(found.counterLine, '0px', 'o contador não tem risco em cima');
    assert.equal(found.halo, 'rgba(0, 0, 0, 0)', 'sem mancha atrás do filtro');
    assert(found.offset >= 0 && found.offset <= 2, 'o filtro começa junto do texto: ' + found.offset);
    assert(found.label <= 1, 'o nome do grupo não ocupa linha no celular');
    assert(found.chip >= 34, 'o filtro continua fácil de tocar');
    assert(found.above <= 18, 'sem vão entre o contador e o filtro: ' + found.above);
    assert(found.below <= 18, 'sem vão entre o filtro e os anúncios: ' + found.below);
    console.log('PASS results clean head');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
