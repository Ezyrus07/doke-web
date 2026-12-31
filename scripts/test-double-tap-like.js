'use strict';
// Dois toques ou dois cliques na publicação curtem. Nunca descurtem: para isso há o coração.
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
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const touch of [true, false]) {
      const context = await browser.newContext({ viewport: touch ? { width: 390, height: 780 } : { width: 1280, height: 800 }, hasTouch: touch });
      await context.route((url) => !url.href.startsWith(origin), (route) => route.abort());
      const page = await context.newPage();
      await page.goto(origin + '/inicio.html');
      await page.waitForFunction(() => window.DokePublicationModal && window.DokeCommentPanel);
      await page.evaluate(() => {
        let liked = false;
        window.calls = [];
        window.DokePublicationCommentsRepository = { viewerId: async () => 'eu', people: async () => new Map(),
          list: async () => ({ total: 0, comments: [] }), quotableService: async () => '',
          likes: async () => ({ liked, total: liked ? 1 : 0 }), setLike: async (id, value) => { window.calls.push(value); liked = value; } };
        window.DokePublicationModal.open({ id: 'p1', description: 'Sala #pintura pronta', photo: '/assets/img/kontrat-logo-lockup.png' }, { ownerId: 'x' });
      });
      const like = page.locator('.doke-publication-modal__like');
      await like.waitFor();
      const box = await page.locator('.doke-publication-modal__media > img').boundingBox();
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      const tap = () => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
      await tap();
      await page.waitForTimeout(500);
      assert.deepStrictEqual(await page.evaluate(() => window.calls), [], 'um toque só não curte');
      await tap(); await tap();
      await page.locator('.doke-publication-modal__burst').waitFor();
      await page.waitForFunction(() => document.querySelector('.doke-publication-modal__like').getAttribute('aria-pressed') === 'true');
      await page.waitForTimeout(500);
      await tap(); await tap();
      await page.waitForTimeout(300);
      assert.deepStrictEqual(await page.evaluate(() => window.calls), [true], 'repetir não descurte');
      await page.waitForFunction(() => !document.querySelector('.doke-publication-modal__burst'));
      // Hashtag na descrição leva às publicações com ela.
      assert.strictEqual(await page.locator('.doke-publication-modal__text a').getAttribute('href'), 'resultados.html?type=publications&q=%23pintura');

      // Compartilhar manda o link da publicação, pelo menu do aparelho.
      await page.evaluate(() => { window.shared = []; navigator.share = async (data) => window.shared.push(data.url); });
      await page.getByRole('button', { name: 'Compartilhar' }).locator('visible=true').click();
      await page.getByRole('button', { name: 'Mais', exact: true }).click();
      assert.deepStrictEqual(await page.evaluate(() => window.shared.map((url) => url.split('/').pop())), ['inicio.html?publicacao=p1']);

      // O mesmo vale no visualizador de workers, comentários incluídos.
      await page.evaluate(async () => {
        document.querySelector('dialog[open]').close();
        window.calls = [];
        const repository = window.DokePublicationCommentsRepository;
        let liked = false;
        repository.likes = async () => ({ liked, total: liked ? 1 : 0 });
        repository.setLike = async (id, value) => { window.calls.push(value); liked = value; };
        repository.list = async () => ({ total: 2, comments: [
          { id: 'c1', parent_id: null, author_id: 'a', body: 'Ficou ótimo, parabéns!', created_at: new Date().toISOString(), author: { name: '@ana' }, likes: 3, liked: true },
          { id: 'r1', parent_id: 'c1', author_id: 'b', body: 'Obrigada!', created_at: new Date().toISOString(), author: { name: '@maria' }, likes: 0, liked: false }] });
        window.KontratPublications = { load: async () => [{ id: 'w1', professional_id: 'x', description: 'Pintura #parede', video: '/nada.mp4', photo: '/assets/img/kontrat-logo-lockup.png' }] };
        // O Início mistura vídeos e fotos numa fileira; o teste monta a própria lista de workers.
        const list = document.querySelector('main').appendChild(document.createElement('section')).appendChild(document.createElement('div'));
        list.dataset.listKind = 'workers';
        window.DokeHomeWorkers.create();
        for (let i = 0; i < 100 && !document.querySelector('[data-list-kind="workers"] article:not([aria-hidden])'); i += 1) await new Promise((done) => setTimeout(done, 50));
        document.querySelector('[data-list-kind="workers"] article:not([aria-hidden])').click();
      });
      await page.locator('.worker-preview__item.is-active .worker-preview__like .doke-publication-modal__like').waitFor();
      const reel = await page.locator('.worker-preview__item.is-active .worker-preview__reel').boundingBox();
      const rx = reel.x + reel.width / 2;
      const ry = reel.y + reel.height / 3;
      for (let i = 0; i < 2; i += 1) await (touch ? page.touchscreen.tap(rx, ry) : page.mouse.click(rx, ry));
      await page.locator('.worker-preview__reel .doke-publication-modal__burst').waitFor();
      await page.waitForFunction(() => window.calls.length === 1);
      assert.strictEqual(await page.locator('.worker-preview__item.is-active .worker-preview__creator-copy a[href*="q=%23"]').getAttribute('href'), 'resultados.html?type=workers&q=%23parede');
      // Como no Instagram: segurar no lado acelera, segurar no meio pausa; soltar volta, sem curtir de novo.
      await page.evaluate(() => {
        const video = document.querySelector('.worker-preview__item.is-active video');
        window.played = [];
        Object.defineProperty(video, 'paused', { configurable: true, get: () => false });
        video.pause = () => window.played.push('pause');
        video.play = async () => { window.played.push('play'); };
      });
      const fast = page.locator('.worker-preview__item.is-active .doke-publication-modal__fast');
      const rate = () => page.evaluate(() => document.querySelector('.worker-preview__item.is-active video').playbackRate);
      const hold = async (x) => { await page.mouse.move(x, ry); await page.mouse.down(); await page.waitForTimeout(500); };
      await hold(reel.x + reel.width * 0.1);
      assert.strictEqual(await rate(), 2);
      assert.strictEqual(await fast.isVisible(), true);
      await page.mouse.up();
      assert.strictEqual(await rate(), 1);
      assert.strictEqual(await fast.isVisible(), false);
      await hold(rx);
      assert.deepStrictEqual(await page.evaluate(() => window.played), ['pause']);
      await page.mouse.up();
      assert.deepStrictEqual(await page.evaluate(() => window.played), ['pause', 'play']);
      assert.strictEqual(await page.evaluate(() => window.calls.length), 1);
      const item = page.locator('.worker-preview__item.is-active');
      const isMuted = () => page.evaluate(() => document.querySelector('.worker-preview__item.is-active video').muted);
      await item.getByRole('button', { name: 'Desligar o som' }).click();
      assert.strictEqual(await isMuted(), true);
      await item.getByRole('button', { name: 'Ligar o som' }).click();
      assert.strictEqual(await isMuted(), false);
      await page.getByRole('button', { name: 'Abrir comentários' }).locator('visible=true').first().click();
      await page.locator('.worker-preview__comments .doke-comment-panel__replies').waitFor();
      assert.strictEqual(await page.locator('.worker-preview__comments').getByRole('button', { name: 'Responder' }).count(), 2);
      // Campo de escrever no cinza padrão, sem contorno colorido.
      assert.deepStrictEqual(await page.locator('.worker-preview__comments .doke-chat-composer__field').evaluate((node) => {
        const style = getComputedStyle(node);
        return [style.backgroundColor, style.borderTopColor];
      }), ['rgb(236, 237, 242)', 'rgba(0, 0, 0, 0)']);
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(require('os').tmpdir(), 'workers-comentarios-' + (touch ? '390' : '1280') + '.png') });

      // O coração aparece antes de o total chegar; a denúncia oferece motivos prontos.
      await page.evaluate(() => {
        window.sent = [];
        const repository = window.DokePublicationCommentsRepository;
        repository.likes = () => new Promise(() => {});
        repository.report = async (id, reason) => window.sent.push(reason);
        document.querySelector('[data-worker-preview-close]').click();
        window.DokePublicationModal.open({ id: 'p2', description: 'Muro', video: '/nada.mp4' }, { ownerId: 'x' });
        const holder = document.body.appendChild(document.createElement('div'));
        holder.id = 'held';
        window.DokePublicationModal.mountActions(holder, { id: 'p3', professional_id: 'x' }, holder);
      });
      assert.strictEqual(await page.locator('#held .doke-publication-modal__like').count(), 1);
      await page.locator('dialog.doke-publication-modal .doke-publication-modal__fast').waitFor({ state: 'attached' });
      await page.evaluate(() => document.querySelector('dialog.doke-publication-modal').close());
      await page.locator('#held .doke-publication-modal__report').dispatchEvent('click');
      await page.getByRole('button', { name: 'Golpe ou propaganda enganosa' }).click();
      await page.getByRole('button', { name: 'Enviar', exact: true }).click();
      await page.waitForFunction(() => window.sent.length === 1);
      assert.deepStrictEqual(await page.evaluate(() => window.sent), ['Golpe ou propaganda enganosa']);
      await context.close();
    }
    console.log('Double tap like: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
