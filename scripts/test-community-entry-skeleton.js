'use strict';
// Carregamento da entrada da comunidade no celular: mesmos blocos da tela real, sem capa em forma de bolha.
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
    await page.route('**/assets/js/**', (route) => route.abort());
    await page.goto(origin + '/comunidade.html', { waitUntil: 'load' });
    const found = await page.evaluate(() => {
      const skeleton = document.querySelector('[data-community-room-skeleton]');
      for (let n = skeleton; n && n !== document.body; n = n.parentElement) { n.hidden = false; if (getComputedStyle(n).display === 'none') n.style.display = 'block'; }
      skeleton.style.removeProperty('display');
      skeleton.dataset.shape = 'home';
      const find = (name) => [...skeleton.querySelectorAll('.community-room-skeleton__home ' + name)];
      const box = (node) => node.getBoundingClientRect();
      const [cover] = find('.community-room-skeleton__cover');
      const rows = find('.community-room-skeleton__row');
      const avatar = find('.community-room-skeleton__avatar')[0];
      const result = {
        radius: getComputedStyle(cover).borderTopLeftRadius,
        width: Math.round(box(cover).width - box(skeleton).width),
        avatar: avatar ? Math.round(box(avatar).width) : 0,
        rows: rows.length,
        gap: rows.length > 1 ? Math.round(box(rows[1]).top - box(rows[0]).bottom) : -1
      };
      cover.hidden = true;
      result.withoutCover = box(cover).height;
      return result;
    });
    assert.equal(found.radius, '0px', 'capa reta, como a da tela');
    assert.equal(found.width, 0, 'capa de ponta a ponta');
    assert.equal(found.avatar, 42, 'avatar no lugar do nome da comunidade');
    assert.equal(found.rows, 3, 'salas em lista');
    assert.equal(found.gap, 4, 'mesmo espaço entre as salas');
    assert.equal(found.withoutCover, 0, 'comunidade sem capa não mostra o bloco');
    console.log('PASS community entry skeleton');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
