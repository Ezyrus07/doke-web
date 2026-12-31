'use strict';
// A busca de Resultados fica no mesmo lugar da do Início, com a lupa no meio do campo e o botão na mesma linha,
// abrindo direto e chegando por dentro do site.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };

const measure = (page) => page.evaluate(() => {
  const shown = (selector) => [...document.querySelectorAll(selector)].find((node) => node.getClientRects().length);
  const box = (node) => node.getBoundingClientRect();
  const form = box(shown('.home-search-hero__card form, .results-searchbar__card form'));
  const lupa = box(shown('.doke-search-pill__button'));
  const botao = box(shown('.doke-search-cta--beside'));
  const meio = (rect) => Math.round(rect.y + rect.height / 2);
  return { topo: Math.round(form.y), altura: Math.round(form.height), lupa: meio(lupa) - meio(form), botao: meio(botao) - meio(form) };
});

// A lista de sugestões abre sem sombra, nas duas telas.
const dropdownShadow = async (page) => {
  await page.locator('.home-search-hero__card input, .results-searchbar__card input').first().click();
  const list = page.locator('.home-search-hero__dropdown:visible').first();
  await list.waitFor({ timeout: 8000 });
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/lista-' + page.viewportSize().width + '.png' });
  return list.evaluate((node) => getComputedStyle(node).boxShadow);
};

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]).slice(1) || 'inicio.html');
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const failures = [];
  const open = async (width, url) => {
    const context = await browser.newContext({ viewport: { width, height: 800 }, locale: 'pt-BR' });
    await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    const page = await context.newPage();
    await page.goto(base + '/' + url);
    await page.waitForTimeout(3000);
    await page.evaluate(() => { document.querySelector('.doke-document-preloader')?.remove(); document.documentElement.removeAttribute('data-auth-guard'); document.body.style.visibility = 'visible'; });
    return { context, page };
  };
  try {
    for (const width of [1430, 1190, 1024, 820]) {
      let { context, page } = await open(width, 'inicio.html');
      const inicio = await measure(page);
      const shadows = [['Início', await dropdownShadow(page)]];
      await page.keyboard.press('Escape');
      await page.evaluate(() => { window.__mesma = true; window.DokeNavigate('resultados.html?q=pintura'); });
      await page.locator('.results-searchbar__card form').waitFor({ timeout: 15000 });
      await page.waitForTimeout(2500);
      assert.equal(await page.evaluate(() => window.__mesma), true, 'navegou sem recarregar');
      const inside = await measure(page);
      await context.close();
      ({ context, page } = await open(width, 'resultados.html?q=pintura'));
      const direct = await measure(page);
      shadows.push(['Resultados', await dropdownShadow(page)]);
      await context.close();
      for (const [where, shadow] of shadows) if (shadow !== 'none') failures.push(`${width} ${where}: lista com sombra ${shadow}`);
      for (const [how, found] of [['direto', direct], ['por dentro', inside]]) {
        const wrong = ['topo', 'altura', 'lupa', 'botao'].filter((key) => Math.abs(found[key] - inicio[key]) > 1);
        if (wrong.length) failures.push(`${width} ${how}: ` + wrong.map((key) => `${key} ${found[key]} (Início ${inicio[key]})`).join(', '));
      }
    }
    assert.deepEqual(failures, []);
    console.log('PASS busca de Resultados igual à do Início');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
