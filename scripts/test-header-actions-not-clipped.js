'use strict';
// No computador, nenhum botão do topo fica cortado pela faixa que o contém.
const assert = require('node:assert'), fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml' };

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    let body = fs.readFileSync(file);
    // Sem scripts: o topo está no HTML e não depende de conta.
    if (file.endsWith('.html')) body = body.toString().replace(/<script[\s\S]*?<\/script>/g, '');
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    response.end(body);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const wrong = [];
  let seen = 0;
  try {
    for (const width of [1100, 1366, 1536]) {
      const page = await browser.newPage({ viewport: { width, height: 720 } });
      await page.route((url) => !url.href.startsWith(origin), (route) => route.abort());
      for (const name of ['comunidade', 'pedidos', 'notificacoes', 'carteira']) {
        await page.goto(origin + '/' + name + '.html', { waitUntil: 'load' });
        const result = await page.evaluate(() => {
          document.querySelector('.doke-document-preloader')?.remove();
          const actions = [...document.querySelectorAll('.app-header .page-header-context__action')].filter((node) => node.getClientRects().length);
          const cut = actions.flatMap((node) => {
            const box = node.getBoundingClientRect();
            for (let parent = node.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
              if (getComputedStyle(parent).overflowY === 'visible') continue;
              const limit = parent.getBoundingClientRect();
              if (box.top < limit.top - 0.5 || box.bottom > limit.bottom + 0.5) return [`${node.textContent.trim()}: botão ${Math.round(box.height)}px em faixa de ${Math.round(limit.height)}px`];
            }
            return [];
          });
          return { total: actions.length, cut };
        });
        seen += result.total;
        result.cut.forEach((line) => wrong.push(`${width} ${name} ${line}`));
      }
      await page.close();
    }
    assert.ok(seen >= 6, 'o teste precisa enxergar os botões do topo: ' + seen);
    assert.deepStrictEqual(wrong, [], 'botão do topo cortado');
    console.log('PASS botões do topo inteiros: ' + seen);
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections?.();
  }
})().catch((error) => { console.error(error); process.exit(1); });
