'use strict';
// Em Pedidos, nada passa da largura do celular, e "Carteira" não quebra no meio.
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
  const failures = [];
  try {
    for (const width of [360, 390, 430]) {
      const context = await browser.newContext({ ...devices['iPhone 13'], viewport: { width, height: 800 } });
      const page = await context.newPage();
      await page.route((target) => target.origin !== origin, (route) => route.abort());
      await page.route('**/assets/js/pages/**', (route) => route.abort());
      await page.route('**/assets/js/core/route-guard.js*', (route) => route.abort());
      await page.goto(origin + '/pedidos.html', { waitUntil: 'load' });
      await page.waitForTimeout(1500);
      const found = await page.evaluate(() => {
        const head = document.querySelector('.orders-head');
        for (let node = head; node && node !== document.body; node = node.parentElement) {
          node.hidden = false;
          if (getComputedStyle(node).display === 'none') node.style.display = 'block';
        }
        head.querySelectorAll('[data-orders-hydration-skeleton]').forEach((node) => node.remove());
        head.querySelectorAll('[hidden]').forEach((node) => { if (!node.matches('option')) node.hidden = false; });
        head.querySelector('[data-orders-quick-count]').textContent = '1';
        const right = (node) => Math.round(node.getBoundingClientRect().right);
        const buttons = [...head.querySelectorAll('.orders-head__actions > *')];
        const select = head.querySelector('.orders-filter').lastElementChild;
        const tops = [...head.querySelectorAll('.orders-side, .orders-head__actions > *, .orders-kind, .orders-filter')].filter((node) => node.getClientRects().length).map((node) => node.getBoundingClientRect().top + node.getBoundingClientRect().height / 2).sort((a, b) => a - b);
        return {
          rows: tops.filter((top, index) => !index || top - tops[index - 1] > 20).length,
          agendaInHead: head.querySelector('button[data-kind="agenda"]').getClientRects().length,
          past: [...head.querySelectorAll('.orders-side, .orders-kind, .orders-filter, .orders-head__actions > *')].filter((node) => right(node) > innerWidth - 8).map((node) => node.className.split(' ')[0] + ' ' + right(node)),
          heights: buttons.map((node) => Math.round(node.getBoundingClientRect().height)),
          select: Math.round(select.getBoundingClientRect().width),
          sideScroll: document.documentElement.scrollWidth - innerWidth
        };
      });
      try {
        assert.deepEqual(found.past, [], 'nada passa da tela');
        assert.ok(found.heights.every((height) => height <= 56), 'os botões ficam numa linha só');
        assert.ok(found.select >= 170, 'o filtro cabe o texto "Aguardando você"');
        assert.ok(found.sideScroll <= 0, 'sem rolagem para o lado');
      } catch (error) { failures.push(width + ': ' + error.message.split('\n')[0] + ' ' + JSON.stringify(found)); }
      try {
        assert.ok(found.rows <= (width >= 390 ? 2 : 3), 'no máximo duas linhas de controles');
        assert.equal(found.agendaInHead, 0, 'a Agenda fica no topo, não ocupa uma linha');
        const agenda = page.getByRole('button', { name: 'Agenda', exact: true });
        assert.equal(await agenda.count(), 1, 'um botão de Agenda no cabeçalho');
        await agenda.click({ timeout: 3000 });
        // Sem os scripts da página, o conteúdo fica invisível aqui: vale o que mudou no botão.
        const opened = await page.evaluate(() => { const button = document.querySelector('.orders-head button[data-kind="agenda"]'); return [button.textContent, getComputedStyle(button).display]; });
        assert.ok(opened[0] === 'Voltar aos pedidos' && opened[1] !== 'none', 'dentro da agenda há como voltar: ' + opened);
      } catch (error) { failures.push(width + ': ' + error.message.split('\n')[0] + ' ' + found.rows); }
      await context.close();
    }
  } finally { await browser.close(); server.close(); }
  assert.deepEqual(failures, []);
  console.log('PASS Pedidos cabe no celular');
})().catch((error) => { console.error(error.actual || error.message); process.exit(1); });
