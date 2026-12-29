// Barra de baixo do celular: solta das bordas, cinco destinos e o nome só no atual.
const assert = require('node:assert'), fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const open = async (file, width) => {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    await page.route((url) => !url.href.startsWith(origin), (route) => route.abort());
    await page.goto(origin + '/' + file, { waitUntil: 'load' });
    await page.waitForTimeout(2500);
    return page;
  };
  const read = (page) => page.evaluate(() => {
    const bar = document.querySelector('.doke-mobile-bottom-nav');
    if (!bar || !bar.getClientRects().length) return null;
    const box = bar.getBoundingClientRect();
    return {
      left: box.left, right: innerWidth - box.right, bottom: innerHeight - box.bottom,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      items: [...bar.querySelectorAll('.doke-mobile-bottom-nav__item')].map((item) => {
        const size = item.getBoundingClientRect(), label = item.querySelector('.doke-mobile-bottom-nav__label');
        return { to: item.getAttribute('href').split('?')[0], name: label.textContent, shown: label.getBoundingClientRect().width > 8,
          current: item.getAttribute('aria-current') === 'page', width: size.width, height: size.height,
          inside: size.left >= box.left && size.right <= box.right };
      })
    };
  });
  const check = (bar, current, where) => {
    assert.ok(bar, where + ': a barra aparece');
    assert.deepStrictEqual(bar.items.map((item) => item.name), ['Início', 'Produtos', 'Pedidos', 'Mensagens', 'Perfil'], where + ': destinos');
    assert.ok(bar.left >= 8 && bar.right >= 8 && bar.bottom >= 8, where + ': solta das bordas ' + JSON.stringify([bar.left, bar.right, bar.bottom]));
    assert.deepStrictEqual(bar.items.filter((item) => item.current).map((item) => item.name), [current], where + ': destino atual');
    assert.deepStrictEqual(bar.items.filter((item) => item.shown).map((item) => item.name), [current], where + ': nome só no atual');
    for (const item of bar.items) assert.ok(item.width >= 44 && item.height >= 44 && item.inside, where + ': toque de ' + item.name + ' ' + JSON.stringify(item));
    assert.ok(bar.overflow <= 0, where + ': sem rolagem para o lado');
  };
  try {
    for (const width of [320, 390, 430]) {
      const page = await open('inicio.html', width);
      check(await read(page), 'Início', 'início ' + width);
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/nova-barra-' + width + '.png' });
      await page.locator('.doke-mobile-bottom-nav__item[href*="mensagens.html"]').click();
      await page.waitForTimeout(3000);
      check(await read(page), 'Mensagens', 'mensagens ' + width);
      await page.close();
    }
    const products = await open('produtos.html', 390);
    check(await read(products), 'Produtos', 'produtos');
    if (process.env.SHOTS) await products.screenshot({ path: process.env.SHOTS + '/nova-barra-produtos.png' });
    await products.close();
    for (const width of [820, 1280]) {
      const page = await open('inicio.html', width);
      assert.strictEqual(await read(page), null, width + ': a barra é só do celular');
      await page.close();
    }
    console.log('mobile bottom bar: ok');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections?.();
  }
})().catch((error) => { console.error(error); process.exit(1); });
