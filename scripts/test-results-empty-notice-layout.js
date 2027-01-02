'use strict';

// O aviso de "nenhum resultado" com os três botões: o texto não pode ser espremido pelos botões.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const base = 'http://kontrat.test/';
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css' };

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ javaScriptEnabled: false });
  await context.route('**/*', (route) => {
    const url = route.request().url();
    const file = path.join(root, decodeURIComponent(url.slice(base.length).split('?')[0]));
    if (!url.startsWith(base) || !TYPES[path.extname(file)] || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, contentType: TYPES[path.extname(file)], body: fs.readFileSync(file) });
  });
  const page = await context.newPage();
  for (const width of [390, 820, 1180, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + 'resultados.html', { waitUntil: 'load' });
    const box = await page.evaluate(() => {
      const notice = document.querySelector('[data-results-inline-empty]');
      for (let node = notice; node; node = node.parentElement) node.hidden = false;
      document.querySelector('[data-results-loading]').hidden = true;
      notice.querySelector('[data-results-empty-register]').hidden = false;
      notice.querySelector('[data-results-explore]').textContent = 'Explorar serviços com estes filtros';
      notice.scrollIntoView({ block: 'center' });
      const rect = (selector) => notice.querySelector(selector).getBoundingClientRect();
      const title = notice.querySelector('[data-results-empty-title]');
      return {
        inner: notice.clientWidth,
        overflow: notice.scrollWidth - notice.clientWidth,
        titleWidth: title.getBoundingClientRect().width,
        titleLines: Math.round(title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight)),
        textBottom: rect('[data-results-empty-text]').bottom,
        actionsTop: rect('.results-inline-empty__actions').top
      };
    });
    assert.ok(box.titleLines <= 2, `${width}px: título em ${box.titleLines} linhas`);
    assert.ok(box.titleWidth >= Math.min(260, box.inner - 48), `${width}px: título com ${box.titleWidth}px`);
    assert.ok(box.actionsTop >= box.textBottom, `${width}px: botões ao lado do texto`);
    assert.ok(box.overflow <= 0, `${width}px: passa da largura em ${box.overflow}px`);
  }
  await browser.close();
  console.log('PASS aviso de nenhum resultado legível do celular ao computador');
})().catch((error) => { console.error(error.message); process.exit(1); });
