'use strict';
// No celular, o cabeçalho segue um padrão: aba principal mostra a foto; tela de dentro mostra voltar, no mesmo lugar.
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
    const context = await browser.newContext({ ...devices['iPhone 13'] });
    const open = async (url) => {
      const page = await context.newPage();
      await page.route((target) => target.origin !== origin, (route) => route.abort());
      await page.route('**/assets/js/core/route-guard.js*', (route) => route.abort());
      await page.goto(origin + '/' + url, { waitUntil: 'load' });
      await page.waitForSelector('[data-doke-mobile-shell] .doke-mobile-shell__leading', { state: 'attached', timeout: 15000 });
      await page.waitForTimeout(800);
      return page;
    };
    const leading = (page) => page.evaluate(() => {
      const node = document.querySelector('[data-doke-mobile-shell] .doke-mobile-shell__leading');
      return node.getAttribute('aria-label') === 'Voltar' ? 'voltar ' + (node.getAttribute('href') || '') : 'foto';
    });

    let page = await open('produtos.html');
    assert.equal(await leading(page), 'foto', 'Produtos é aba principal');
    await page.close();
    page = await open('produtos.html?ver=carrinho');
    assert.equal(await leading(page), 'voltar produtos.html', 'o carrinho volta para Produtos');
    await page.close();

    // Sem conta, a tela abre numa área com o aviso; é o mesmo modo de quem tocou numa área.
    page = await open('configuracoes.html?tab=display');
    await page.waitForTimeout(500);
    assert.equal((await leading(page)).trim(), 'voltar', 'dentro de uma área, voltar fica no cabeçalho');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.settings-panel-topbar')).display), 'none', 'sem uma segunda linha de voltar');
    await page.evaluate(() => document.querySelector('[data-doke-mobile-shell] .doke-mobile-shell__back').click());
    await page.waitForTimeout(500);
    assert.equal(await leading(page), 'foto', 'voltar devolve a lista');
    assert.equal(await page.evaluate(() => document.body.classList.contains('settings-narrow-menu-mode')), true);
    console.log('PASS cabeçalhos do celular');
  } finally { await browser.close(); server.close(); }
})().catch((error) => { console.error(error.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
