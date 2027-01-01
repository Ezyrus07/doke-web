// Publicação aberta: ✕ no cabeçalho e, com os comentários, sem faixa sobrando ao lado.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      response.writeHead(404);
      return response.end();
    }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const [width, height] of [[393, 760], [1280, 800]]) {
      const context = await browser.newContext({ viewport: { width, height } });
      await context.route((url) => !url.href.startsWith(origin), (route) => route.abort());
      const page = await context.newPage();
      await page.goto(origin + '/inicio.html');
      await page.waitForFunction(() => window.DokePublicationModal && window.DokeCommentPanel);
      await page.evaluate(() => {
        window.DokePublicationModal.open({ id: 'p1', description: 'Sala pintada', photo: '/assets/img/kontrat-logo-lockup.png' }, { ownerId: 'x' });
      });
      // Quem publicou fica no topo, e a janela abre sem o ✕ marcado.
      assert.deepStrictEqual(await page.evaluate(() => [Boolean(document.querySelector('.doke-publication-modal__head .doke-publication-modal__author')),
        document.activeElement.classList.contains('doke-publication-modal__close')]), [true, false]);
      await page.click('.doke-publication-modal__open-comments');
      const box = await page.evaluate(() => {
        const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
        const head = rect('.doke-publication-modal__head');
        return {
          dialog: rect('.doke-publication-modal').width,
          close: rect('.doke-publication-modal__head .doke-publication-modal__close').bottom <= head.bottom,
          photoBelow: rect('.doke-publication-modal__media > img').top >= head.bottom - 1
        };
      });
      assert.deepStrictEqual(box, { dialog: width < 760 ? width : 960, close: true, photoBelow: true });
      await context.close();
    }
    // Com duas fotos, arrastar o dedo para o lado troca a foto, e o 1 e 2 acompanham.
    const context = await browser.newContext({ viewport: { width: 393, height: 760 }, hasTouch: true, isMobile: true });
    await context.route((url) => !url.href.startsWith(origin), (route) => route.abort());
    const page = await context.newPage();
    await page.goto(origin + '/inicio.html');
    await page.waitForFunction(() => window.DokePublicationModal && window.DokeCommentPanel);
    await page.evaluate(() => {
      const photos = ['/assets/img/kontrat-logo-lockup.png', '/assets/img/kontrat-favicon.png'];
      window.DokePublicationModal.open({ id: 'p2', description: 'Duas fotos', photo: photos[0], photos }, { ownerId: 'x' });
    });
    const image = page.locator('.doke-publication-modal__media > img');
    await image.waitFor();
    await page.waitForTimeout(600);
    const touch = await context.newCDPSession(page);
    const swipe = async (dx, dy) => {
      const box = await image.boundingBox();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let step = 1; step <= 6; step += 1) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * step / 6, y: y + dy * step / 6 }] });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(150);
    };
    const shown = async () => [(await image.getAttribute('src')).split('/').pop(), await page.locator('.doke-publication-modal__photos button[aria-pressed="true"]').innerText()];
    await swipe(-150, 0);
    assert.deepStrictEqual(await shown(), ['kontrat-favicon.png', '2'], 'arrastar para a esquerda vai para a próxima');
    await swipe(-150, 0);
    assert.deepStrictEqual(await shown(), ['kontrat-favicon.png', '2'], 'na última, fica');
    await swipe(150, 0);
    assert.deepStrictEqual(await shown(), ['kontrat-logo-lockup.png', '1'], 'arrastar para a direita volta');
    await swipe(-10, -150);
    assert.deepStrictEqual(await shown(), ['kontrat-logo-lockup.png', '1'], 'rolar para cima não troca a foto');
    await context.close();
    console.log('Publication modal layout: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
