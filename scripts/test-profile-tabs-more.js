'use strict';
// Perfil no celular: três abas e "Mais". Nada cortado nem escondido para o lado; no computador, todas as abas.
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
    for (const file of ['perfil-profissional.html', 'perfil.html']) {
      for (const device of [devices['iPhone SE'], devices['iPhone 13'], { viewport: { width: 1280, height: 800 } }]) {
        const context = await browser.newContext(device);
        const page = await context.newPage();
        await page.route((target) => target.origin !== origin, (route) => route.abort());
        await page.route((target) => /\/assets\/js\/(pages\/|core\/route-guard)/.test(target.pathname) && !target.pathname.endsWith('profile-experience-core.js'), (route) => route.abort());
        await page.goto(origin + '/' + file, { waitUntil: 'load' });
        await page.waitForTimeout(700);
        await page.evaluate(() => {
          const hero = document.querySelector('.profile-hero');
          for (let node = hero; node && node !== document.body; node = node.parentElement) { node.hidden = false; if (getComputedStyle(node).display === 'none') node.style.display = 'block'; }
          document.querySelectorAll('[data-profile-hydration-skeleton], [data-professional-profile-hydration-skeleton]').forEach((node) => node.remove());
        });
        const nav = page.locator('nav.profile-tabs').first();
        const more = nav.locator('[data-profile-tabs-more]');
        const read = () => nav.evaluate((node) => {
          const shown = [...node.children].filter((child) => child.getClientRects().length);
          const box = node.getBoundingClientRect();
          return { names: shown.map((child) => child.textContent.trim()), overflow: node.scrollWidth - node.clientWidth,
            outside: shown.filter((child) => child.getBoundingClientRect().right > box.right + 1).length,
            lines: new Set(shown.map((child) => Math.round(child.getBoundingClientRect().top))).size };
        });
        const where = file + ' ' + device.viewport.width;
        const closed = await read();
        if (device.viewport.width > 560) {
          assert.equal(closed.names.length, 9, where + ': todas as abas');
          assert.equal(await more.isVisible(), false, where + ': sem "Mais"');
        } else {
          assert.deepEqual(closed.names, ['Anúncios', 'Produtos', 'Avaliações', 'Mais'], where);
          assert(closed.overflow <= 0 && closed.outside === 0 && closed.lines === 1, where + ': uma linha, nada cortado ' + JSON.stringify(closed));
          await more.click();
          const open = await read();
          assert.equal(open.names.length, 10, where + ': aberto mostra tudo');
          assert(open.overflow <= 0 && open.outside === 0, where + ': nada cortado aberto');
          assert.equal(await more.getAttribute('aria-expanded'), 'true');
          await nav.locator('a[href="#profile-about"]').click();
          await page.waitForTimeout(200);
          const chosen = await read();
          assert.deepEqual(chosen.names, ['Anúncios', 'Produtos', 'Avaliações', 'Sobre'], where + ': o botão mostra a área escolhida');
          assert.equal(await more.evaluate((node) => getComputedStyle(node).borderBottomColor !== 'rgba(0, 0, 0, 0)'), true, where + ': com o traço');
          await nav.locator('a[href="#profile-ads"]').click();
          await page.waitForTimeout(200);
          assert.equal((await more.textContent()).trim(), 'Mais', where + ': volta a ser "Mais"');
        }
        await context.close();
      }
    }
    console.log('PASS profile tabs more');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
