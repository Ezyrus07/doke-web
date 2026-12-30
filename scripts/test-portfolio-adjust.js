'use strict';
// Ajustar antes de publicar: dois dedos aproximam, girar, voltar ao original e antes/depois lado a lado.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('perfil-profissional.html').replace(/<script[\s\S]*?<\/script>/g, '')
  .replace(/<section class="doke-document-preloader"[\s\S]*?<\/section>/, '');

(async () => {
  const server = http.createServer((request, response) => {
    const url = decodeURIComponent(request.url.split('?')[0]);
    if (url === '/t.html') { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return response.end(html); }
    const file = path.join(root, url);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': { '.js': 'text/javascript', '.css': 'text/css' }[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
    await page.route((url) => !url.href.startsWith(origin), (route) => route.abort());
    await page.goto(origin + '/t.html');
    // Sem conta no teste: a trava de entrada bloquearia os toques.
    await page.evaluate(() => document.documentElement.removeAttribute('data-auth-guard'));
    await page.addScriptTag({ url: '/assets/js/ui/system-dialog.js' });
    await page.addScriptTag({ url: '/assets/js/pages/profile/portfolio-composer.js' });
    await page.evaluate(() => {
      const dialog = document.querySelector('[data-portfolio-editor]').closest('dialog');
      const opener = document.body.appendChild(document.createElement('button'));
      window.published = [];
      window.DokePortfolioComposer.mount(dialog, opener, { signal: new AbortController().signal, canPublish: () => true,
        publish: async (draft) => { window.published.push(draft); } });
      opener.click();
    });
    const photo = async (name, color) => ({ name, mimeType: 'image/png', buffer: Buffer.from((await page.evaluate((fill) => {
      const canvas = document.createElement('canvas'); canvas.width = 400; canvas.height = 200;
      const context = canvas.getContext('2d'); context.fillStyle = fill; context.fillRect(0, 0, 400, 200);
      return canvas.toDataURL('image/png').split(',')[1];
    }, color)), 'base64') });
    await page.setInputFiles('input[name="media"]', [await photo('antes.png', '#a00'), await photo('depois.png', '#0a0')]);
    const stage = page.locator('[data-portfolio-stage]');
    const sizes = () => stage.locator('canvas:visible').evaluateAll((list) => list.map((c) => [c.width, c.height]));
    const zoom = () => page.locator('input[name="cropZoom"]').inputValue().then(Number);
    await stage.locator('canvas').first().waitFor({ state: 'visible' });
    assert.deepStrictEqual(await sizes(), [[400, 200]]);

    // Formato em botões, um toque só.
    await page.getByRole('button', { name: 'Quadrado', exact: true }).click();
    assert.deepStrictEqual(await sizes(), [[200, 200]]);
    assert.strictEqual(await page.getByRole('button', { name: 'Quadrado', exact: true }).getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'Original', exact: true }).click();
    assert.deepStrictEqual(await sizes(), [[400, 200]]);

    // Dois dedos se afastando aproximam.
    await stage.evaluate((node) => {
      const canvas = node.querySelector('canvas');
      canvas.setPointerCapture = node.setPointerCapture = () => {};
      const send = (type, id, x) => canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: id, pointerType: 'touch', button: 0, clientX: x, clientY: 100 }));
      send('pointerdown', 1, 150); send('pointerdown', 2, 200); send('pointermove', 2, 250); send('pointerup', 1, 150); send('pointerup', 2, 250);
    });
    assert.strictEqual(await zoom(), 2);

    const turn = page.getByRole('button', { name: 'Girar' });
    const reset = page.getByRole('button', { name: 'Voltar ao original' });
    await reset.click();
    assert.strictEqual(await zoom(), 1);
    assert.ok(await reset.isDisabled(), 'sem mudança não há o que desfazer');
    await turn.click();
    assert.deepStrictEqual(await sizes(), [[200, 400]], 'girar troca largura e altura');
    await reset.click();
    assert.deepStrictEqual(await sizes(), [[400, 200]]);

    await page.locator('input[name="beforeAfter"]').check();
    assert.strictEqual((await sizes()).length, 2, 'antes e depois aparecem lado a lado');
    // Tocar numa delas escolhe qual ajustar.
    await stage.locator('canvas:visible').first().click();
    await turn.click();
    assert.deepStrictEqual(await sizes(), [[200, 400], [400, 200]]);

    // A foto publicada sai girada.
    await page.locator('[data-portfolio-next]').click();
    await page.locator('textarea[name="description"]').fill('Sala');
    await page.getByRole('button', { name: 'Publicar' }).click();
    await page.waitForFunction(() => window.published.length === 1);
    const size = await page.evaluate(async () => { const image = await createImageBitmap(window.published[0].file); return [image.width, image.height]; });
    assert.deepStrictEqual(size, [200, 400]);
    console.log('Portfolio adjust: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message); process.exit(1); });
