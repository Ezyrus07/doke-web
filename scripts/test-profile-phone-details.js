'use strict';
// Perfil no celular: selo com o "certo" no meio, título da aba com o botão na mesma linha, sem quadro em volta.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { webkit, devices } = require('playwright');
const root = path.resolve(__dirname, '..');

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { response.statusCode = 404; return response.end(); }
    response.setHeader('content-type', { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' }[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await webkit.launch();
  try {
    const page = await (await browser.newContext(devices['iPhone 13'])).newPage();
    await page.route((target) => target.origin !== origin, (route) => route.abort());
    await page.route('**/assets/js/pages/**', (route) => route.abort());
    await page.route('**/assets/js/core/route-guard.js*', (route) => route.abort());
    await page.goto(origin + '/perfil-profissional.html', { waitUntil: 'load' });
    await page.waitForTimeout(900);
    const found = await page.evaluate(() => {
      const open = (node) => { for (let n = node; n && n !== document.body; n = n.parentElement) { n.hidden = false; if (getComputedStyle(n).display === 'none') n.style.display = 'block'; } };
      const section = document.querySelector('#profile-products');
      open(document.querySelector('.profile-hero'));
      open(section);
      document.querySelectorAll('[data-profile-hydration-skeleton], [data-professional-profile-hydration-skeleton]').forEach((node) => node.remove());
      const badge = document.querySelector('.profile-badges .doke-badge');
      badge.hidden = false;
      const tools = section.querySelector('.profile-owner-section-tools');
      const title = tools.firstElementChild;
      const sides = document.createElement('div');
      sides.className = 'profile-products__sides';
      sides.innerHTML = '<button class="doke-filter-chip doke-chip doke-btn is-active">À venda</button><button class="doke-filter-chip doke-chip doke-btn">Para alugar</button>';
      title.after(sides);
      const button = tools.querySelector('[data-product-add]');
      const box = (node) => node.getBoundingClientRect();
      const middle = (node) => box(node).top + box(node).height / 2;
      const style = getComputedStyle(tools);
      return {
        frame: [style.borderTopWidth, style.backgroundColor, style.boxShadow, style.paddingLeft],
        sameLine: Math.abs(middle(title) - middle(button)),
        rightEdge: Math.round(box(tools).right - box(button).right),
        below: Math.round(box(sides).top - box(button).bottom),
        size: parseFloat(getComputedStyle(title).fontSize)
      };
    });
    // Onde o branco do "certo" cai dentro do selo, medido na imagem.
    const shot = (await page.locator('.profile-badges .doke-badge').first().screenshot()).toString('base64');
    const tick = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, image.width, image.height).data;
      const half = image.width / 2;
      let top = image.height, bottom = 0;
      for (let y = 0; y < image.height; y += 1) for (let x = 0; x < image.width; x += 1) {
        const i = (y * image.width + x) * 4;
        // Só dentro do círculo: os cantos da imagem mostram o fundo claro da página.
        if (Math.hypot(x - half, y - half) < half * 0.8 && pixels[i] > 220 && pixels[i + 1] > 220 && pixels[i + 2] > 220) { top = Math.min(top, y); bottom = Math.max(bottom, y); }
      }
      return ((top + bottom) / 2) / image.height;
    }, shot);
    assert(tick > 0.38 && tick < 0.62, 'o "certo" fica no meio do selo: ' + tick.toFixed(2));
    assert.deepEqual(found.frame, ['0px', 'rgba(0, 0, 0, 0)', 'none', '0px'], 'título sem quadro em volta');
    assert(found.sameLine <= 2, 'título e botão na mesma linha: ' + found.sameLine);
    assert(Math.abs(found.rightEdge) <= 2, 'botão na ponta direita: ' + found.rightEdge);
    assert(found.below >= 4, 'os filtros ficam embaixo');
    assert(found.size >= 17, 'título do tamanho dos outros: ' + found.size);
    console.log('PASS profile phone details');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
