'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium, webkit } = require('playwright');

const root = path.join(__dirname, '..');
const pages = ['inicio', 'detalhe-anuncio', 'resultados', 'perfil', 'perfil-profissional', 'meu-perfil'];
const dependencies = ['publication-link', 'publication-share', 'publication-modal', 'messages-repository', 'message-command-executor',
  'message-service', 'message-delivery-service', 'community-server-repository', 'session', 'supabase-config'];
const html = (page) => fs.readFileSync(path.join(root, page + '.html'), 'utf8');
for (const page of pages) {
  for (const name of dependencies) assert.match(html(page), new RegExp('/' + name + '\\.js\\?v='), page + ' ' + name);
}
for (const page of ['mensagens', 'comunidade', 'comunidade-interna']) {
  for (const name of ['publication-link\\.js', 'publication-link\\.css', 'professional-portfolio-repository\\.js']) {
    assert.match(html(page), new RegExp('/' + name + '\\?v='), page + ' ' + name);
  }
}

const fixture = '<!doctype html><meta charset="utf-8"><button id="trigger">Abrir</button><p id="text"></p>'
  + '<link rel="stylesheet" href="/assets/css/components/publication-share.css">'
  + '<script src="/assets/js/components/publication-link.js"></script><script src="/assets/js/components/publication-share.js"></script>';
const mock = () => {
  window.deliveries = [];
  window.account = 'ana';
  window.DokeSupabase = { getClient: () => ({ auth: { getSession: async () => ({ data: {
    session: window.account ? { user: { id: window.account } } : null
  } }) } }) };
  window.Doke = {
    session: { getCurrentUser: () => ({ id: window.account }) },
    services: {
      messages: { listConversations: async () => [
        { id: 'order-old', peerId: 'bia', name: '@bia', orderId: 'o1', updatedAt: '2026-01-01' },
        { id: 'thread', peerId: 'bia', name: '@bia', updatedAt: '2026-01-02',
          avatarUrl: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="180"><rect width="60" height="180" fill="teal"/></svg>') },
        { id: 'closed', peerId: 'leo', name: '@leo', updatedAt: '2026-01-03' },
        { id: 'other', peerId: 'leo', name: '@leo', orderId: 'o2', updatedAt: '2026-01-01' }
      ] },
      messageDelivery: {
        list: () => [],
        send: (id, payload) => {
          if (id === 'closed') return { commandId: 'refused', completion: Promise.reject(new Error('closed')) };
          window.deliveries.push([id, payload.text]);
          return { commandId: 'command', completion: Promise.resolve({ id: 'ok' }) };
        }
      }
    }
  };
  window.DokeCommunityRepository = {
    list: async () => [{ id: 'blocked', name: 'Bairro', is_member: true }, { id: 'ok', name: 'Oficina', is_member: true }, { id: 'outside', name: 'Outra' }],
    myPermissions: async () => [],
    channels: async (id) => [{ id: 'general', name: 'Geral', is_default: true }, { id: 'read', name: 'Avisos', read_only: true }]
      .concat(id === 'ok' ? [{ id: 'jobs', name: 'Vagas' }] : []),
    publish: async (id, url, channel) => {
      if (id === 'blocked') throw new Error('DOKE_COMMUNITY_BLOCKED_LINK');
      window.deliveries.push([id, channel, url]);
    }
  };
};

(async () => {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://www.localhost');
    if (url.pathname === '/fixture') { response.setHeader('content-type', 'text/html'); return response.end(fixture); }
    const file = path.join(root, url.pathname);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { response.statusCode = 404; return response.end(); }
    response.setHeader('content-type', { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' }[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const [engine, width] of [[chromium, 390], [webkit, 820], [chromium, 1366]]) {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: { width, height: 844 } });
        await page.addInitScript(mock);
        await page.goto(origin + '/fixture');
        await page.evaluate(() => {
          const trigger = document.querySelector('#trigger');
          trigger.addEventListener('click', () => window.DokePublicationShare.open(window.DokePublicationLink.url('post-1'), trigger));
        });
        const sent = () => page.evaluate(() => window.deliveries);
        const person = (name) => page.getByRole('button', { name, exact: true });
        const send = () => page.getByRole('button', { name: 'Enviar', exact: true });
        await page.locator('#trigger').click();
        await person('@bia').waitFor();
        assert.equal(await page.locator('.doke-share__person').count(), 4, 'duas pessoas (uma vez cada) e duas comunidades');
        assert.equal(await send().isVisible(), false);
        assert.equal(await page.getByText('WhatsApp').count(), 0);
        const photo = await page.locator('.doke-share__photo img').boundingBox();
        assert.equal(Math.round(photo.width), Math.round(photo.height), 'foto em pé não estica');
        await page.getByLabel('Pesquisar').fill('@bia');
        assert.equal(await page.locator('.doke-share__person').count(), 1);
        await page.getByLabel('Pesquisar').fill('');
        await person('@bia').click();
        await person('Bairro').click();
        await person('Oficina').click();
        await page.getByRole('button', { name: 'Vagas' }).click();
        assert.equal(await page.getByRole('button', { name: 'Avisos' }).count(), 0, 'chat só de leitura não aparece');
        assert.equal(await page.locator('.doke-share__chat').count(), 1, 'quem só tem um chat não pergunta');
        assert.equal(await page.locator('.doke-share__outside').isVisible(), false);
        if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/share-' + width + '.png' });
        await send().click();
        await page.getByText('Bairro: não aceita links.').waitFor();
        assert.deepEqual(await sent(), [
          ['thread', origin + '/inicio.html?publicacao=post-1'], ['ok', 'jobs', origin + '/inicio.html?publicacao=post-1']
        ]);
        assert.equal(await person('Bairro').getAttribute('aria-pressed'), 'true', 'só o que falhou continua marcado');
        assert.equal(await person('@bia').getAttribute('aria-pressed'), 'false');
        await person('Bairro').click();
        await person('@leo').click();
        await send().click();
        // A conversa direta recusou: vai pela outra conversa com a mesma pessoa.
        await page.getByText('Enviado.', { exact: true }).waitFor();
        await page.locator('dialog').waitFor({ state: 'detached' });
        assert.equal((await sent()).length, 3);
        assert.equal((await sent())[2][0], 'other');
        await page.evaluate(() => { window.account = ''; });
        await page.locator('#trigger').click();
        await page.getByRole('link', { name: 'Entrar' }).waitFor();
        assert.equal(await page.locator('.doke-share__person').count(), 0);
        await page.getByRole('button', { name: 'Fechar' }).click();
        await page.evaluate(() => {
          window.account = 'ana';
          window.DokeProfessionalPortfolioRepository = { listRecent: async (limit, id) => (id === 'gone' ? [] : [{
            professional_id: 'bia', description: 'Sala <b>limpa</b>', photo: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
            video: id === 'clip' ? '/clip.mp4' : undefined }]) };
          window.DokeSupabase = { getClient: () => ({ from: () => ({ select: () => ({ eq: async () => ({ data: [{ username: 'bia' }] }) }) }) }) };
        });
        for (const [text, linked] of [['https://staging.example/inicio.html?publicacao=post-1', 'post-1'],
          ['/inicio.html?publicacao=clip', 'clip'], ['/inicio.html?publicacao=gone', 'gone'], ['https://example.com/', ''],
          ['javascript:alert(1)', ''], ['<img src=x onerror=alert(1)>', ''], ['/inicio.html?publicacao=post-1&x=2', '']]) {
          await page.locator('#text').evaluate((node, value) => {
            node.textContent = value;
            window.DokePublicationLink.render(node);
          }, text);
          await page.waitForTimeout(50);
          const actual = await page.locator('#text').evaluate((node) => [node.querySelector('a')?.href || '',
            node.textContent, node.querySelectorAll('video').length, node.querySelectorAll('b').length]);
          if (!linked) assert.deepEqual(actual, ['', text, 0, 0]);
          else {
            assert.equal(actual[0], origin + '/inicio.html?publicacao=' + linked);
            assert.equal(actual[1], linked === 'gone' ? 'Essa publicação não está mais disponível.' : '@biaSala <b>limpa</b>');
            assert.deepEqual(actual.slice(2), [linked === 'clip' ? 1 : 0, 0]);
          }
        }
        // Tocar no cartão abre na própria página: foto na janela, vídeo no visualizador de workers.
        await page.route(/(load-failed|publication-comments-repository|comment-panel|publication-modal|professional-portfolio|workers)\.js/, (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
        await page.evaluate(() => {
          window.opened = [];
          window.DokePublicationModal = { open: (post) => window.opened.push(post.video ? 'errado' : 'publicacao') };
          window.DokeHomeWorkers = { open: (posts, id, trigger, authors) => window.opened.push('worker ' + authors.get('bia').name) };
          window.addEventListener('click', () => { window.stayed = true; });
        });
        const address = page.url();
        for (const [id, count] of [['post-1', 1], ['clip', 2]]) {
          await page.locator('#text').evaluate((node, value) => {
            node.textContent = value;
            window.DokePublicationLink.render(node);
          }, '/inicio.html?publicacao=' + id);
          await page.locator('a.doke-shared-post').click();
          await page.waitForFunction((size) => window.opened.length === size, count);
        }
        assert.deepEqual(await page.evaluate(() => window.opened), ['publicacao', 'worker @bia']);
        assert.equal(page.url(), address, 'não sai da conversa');
        // A navegação interna desliga ou tira os estilos da página anterior; o worker tem de trazê-los de volta.
        const sheets = () => page.evaluate(() => ['before-after-workers-preview', 'workers-feed-base', 'workers-feed-card-layout', 'overlay-contract']
          .filter((name) => ![...document.querySelectorAll('link[rel="stylesheet"]')].some((link) => link.href.includes(name) && link.media !== 'not all')));
        for (const [step, harm] of [[3, (link) => { link.media = 'not all'; }], [4, (link) => link.remove()]]) {
          await page.locator('link[rel="stylesheet"]').evaluateAll((links, code) => links
            .filter((link) => !link.href.includes('publication-share.css')).forEach(eval(code)), harm.toString());
          await page.locator('a.doke-shared-post').click();
          await page.waitForFunction((size) => window.opened.length === size, step);
          assert.deepEqual(await sheets(), [], 'o worker abre com todos os estilos ligados');
        }
        console.log(engine.name(), width, 'PASS');
      } finally { await browser.close(); }
    }
  } finally { server.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
