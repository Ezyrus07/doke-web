'use strict';
// Cortar começo e fim do vídeo: o arquivo não muda; só o trecho escolhido toca.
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
    for (const supported of [false, true]) {
      const page = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
      await page.route((url) => !url.href.startsWith(origin), (route) => route.abort());
      await page.goto(origin + '/t.html');
      await page.evaluate(() => document.documentElement.removeAttribute('data-auth-guard'));
      for (const script of ['ui/system-dialog.js', 'components/publication-modal.js', 'pages/profile/portfolio-composer.js']) {
        await page.addScriptTag({ url: '/assets/js/' + script });
      }
      // O vídeo gravado na hora não informa a duração; o teste diz que tem 10 s.
      await page.evaluate((canTrim) => {
        Object.defineProperty(HTMLMediaElement.prototype, 'duration', { configurable: true, get: () => 10 });
        const dialog = document.querySelector('[data-portfolio-editor]').closest('dialog');
        const opener = document.body.appendChild(document.createElement('button'));
        window.published = [];
        window.DokePortfolioComposer.mount(dialog, opener, { signal: new AbortController().signal, canPublish: () => true,
          canTrim: async () => canTrim, publish: async (draft) => { window.published.push(draft); } });
        opener.click();
      }, supported);
      const video = Buffer.from(await page.evaluate(async () => {
        const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 90;
        const context = canvas.getContext('2d');
        const recorder = new MediaRecorder(canvas.captureStream(10), { mimeType: 'video/webm' });
        const chunks = []; recorder.ondataavailable = (event) => chunks.push(event.data);
        recorder.start();
        for (let i = 0; i < 12; i += 1) { context.fillStyle = i % 2 ? '#a00' : '#00a'; context.fillRect(0, 0, 160, 90); await new Promise((done) => setTimeout(done, 100)); }
        await new Promise((done) => { recorder.onstop = done; recorder.stop(); });
        return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
      }));
      await page.setInputFiles('input[name="media"]', { name: 'obra.webm', mimeType: 'video/webm', buffer: video });
      await page.locator('[data-portfolio-stage] video').waitFor();
      const trim = page.locator('[data-portfolio-trim]');
      if (supported) {
        await trim.waitFor();
        await page.getByLabel('Começo').fill('2');
        await page.getByLabel('Fim').fill('7.5');
        // Começo e fim nunca se cruzam: sobra pelo menos 1 segundo.
        await page.getByLabel('Começo').fill('9');
        assert.strictEqual(await page.getByLabel('Começo').inputValue(), '6.5');
        await page.getByLabel('Começo').fill('2');
      } else {
        await page.waitForTimeout(300);
        assert.ok(await trim.isHidden(), 'sem o banco atualizado o corte não aparece');
      }
      await page.locator('[data-portfolio-next]').click();
      await page.locator('textarea[name="description"]').fill('Obra');
      await page.getByRole('button', { name: 'Publicar' }).click();
      await page.waitForFunction(() => window.published.length === 1);
      assert.strictEqual(await page.evaluate(() => window.published[0].videoFrame), supported ? 'original/50/50/2-7.5' : 'original/50/50');

      // Quem assiste vê só o trecho.
      const played = await page.evaluate(() => {
        const node = document.createElement('video');
        window.DokePublicationModal.playRange(node, { video_frame: 'original/50/50/2-7.5' });
        const at = (time) => { let current = time; Object.defineProperty(node, 'currentTime', { configurable: true, get: () => current, set: (value) => { current = value; } });
          node.dispatchEvent(new Event('timeupdate')); return current; };
        return [at(0), at(5), at(7.6)];
      });
      assert.deepStrictEqual(played, [2, 5, 2]);
      await page.context().close();
    }
    const sql = read('supabase/migrations/20261230310000_video_trim.sql');
    assert.ok(/portfolio_video_trim/.test(sql) && /video_frame_check/.test(sql));
    console.log('Video trim: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
