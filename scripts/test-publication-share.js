'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium, webkit } = require('playwright');

const root = path.join(__dirname, '..');
const pages = ['inicio', 'detalhe-anuncio', 'resultados', 'perfil', 'perfil-profissional', 'meu-perfil'];
const dependencies = ['publication-link', 'publication-share', 'publication-modal', 'messages-repository', 'message-command-executor',
  'message-service', 'message-delivery-service', 'community-server-repository', 'session', 'supabase-config', 'doke-lite-select'];
const html = (page) => fs.readFileSync(path.join(root, page + '.html'), 'utf8');
for (const page of pages) {
  for (const name of dependencies) assert.match(html(page), new RegExp('/' + name + '\\.js\\?v='), page + ' ' + name);
}
for (const page of ['mensagens', 'comunidade', 'comunidade-interna']) {
  assert.match(html(page), /\/publication-link\.js\?v=/, page);
}

// Escolhe no seletor padrão, como a pessoa faz.
const pick = async (page, field, value) => {
  await page.getByRole('button', { name: field, exact: true }).click();
  await page.locator('.doke-select-menu__option[data-doke-select-value="' + value + '"]').click();
};
const fixture = '<!doctype html><meta charset="utf-8"><button id="trigger">Compartilhar</button><p id="text"></p>'
  + '<link rel="stylesheet" href="/assets/css/components/forms/form-controls.css"><script src="/assets/js/components/doke-lite-select.js"></script><script src="/assets/js/components/publication-link.js"></script><script src="/assets/js/components/publication-share.js"></script>';
const mock = () => {
  window.deliveries = [];
  window.account = 'ana';
  window.DokeSupabase = { getClient: () => ({ auth: { getSession: async () => ({ data: {
    session: window.account ? { user: { id: window.account } } : null
  } }) } }) };
  window.Doke = {
    session: { getCurrentUser: () => ({ id: window.account }) },
    services: {
      messages: { listConversations: async () => [{ id: 'thread', name: '@bia' }, { id: 'other', name: '@leo' }] },
      messageDelivery: {
        send: (id, payload) => {
          window.deliveries.push([id, payload.text]);
          return { commandId: 'command', completion: Promise.resolve({ id: 'ok' }) };
        }
      }
    }
  };
  window.DokeCommunityRepository = {
    list: async () => [{ id: 'blocked', name: 'Bairro', is_member: true }, { id: 'ok', name: 'Oficina', is_member: true }, { id: 'outside', name: 'Outra' }],
    myPermissions: async () => [],
    channels: async () => [{ id: 'general', name: 'Geral' }, { id: 'read', name: 'Avisos', read_only: true }],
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
        await page.locator('#trigger').click();
        await page.getByRole('button', { name: 'Enviar em Mensagens' }).click();
        await page.getByLabel('Buscar conversa').fill('@bia');
        assert.equal(await page.locator('select[name="destination"] option').count(), 2);
        await pick(page, 'Conversa', 'thread');
        await page.getByRole('button', { name: 'Enviar', exact: true }).click();
        await page.getByText('Enviado.', { exact: true }).waitFor();
        assert.equal(await page.getByRole('link', { name: 'Abrir conversa' }).getAttribute('href'), 'mensagens.html?conversation=thread');
        await page.getByRole('button', { name: 'Fechar' }).click();
        await page.locator('#trigger').click();
        await page.getByRole('button', { name: 'Enviar para uma comunidade' }).click();
        await pick(page, 'Comunidade', 'blocked');
        await pick(page, 'Canal', 'general');
        assert.equal(await page.locator('option[value="read"]').count(), 0);
        if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/share-' + width + '.png' });
        await page.getByRole('button', { name: 'Enviar', exact: true }).click();
        await page.getByText('Esta comunidade não aceita links. Escolha outro destino.').waitFor();
        await pick(page, 'Comunidade', 'ok');
        await pick(page, 'Canal', 'general');
        await page.getByRole('button', { name: 'Enviar', exact: true }).click();
        await page.getByText('Enviado.', { exact: true }).waitFor();
        assert.equal(await page.getByRole('link', { name: 'Abrir canal' }).getAttribute('href'), 'comunidade.html?c=ok&canal=general');
        assert.deepEqual(await page.evaluate(() => window.deliveries), [
          ['thread', origin + '/inicio.html?publicacao=post-1'], ['ok', 'general', origin + '/inicio.html?publicacao=post-1']
        ]);
        await page.getByRole('button', { name: 'Fechar' }).click();
        await page.evaluate(() => { window.account = ''; });
        await page.locator('#trigger').click();
        await page.getByRole('button', { name: 'Enviar em Mensagens' }).click();
        await page.getByRole('link', { name: 'Entrar' }).waitFor();
        await page.getByRole('button', { name: 'Fechar' }).click();
        for (const [text, linked] of [['https://staging.example/inicio.html?publicacao=post-1', true],
          ['/inicio.html?publicacao=post-1', true], ['https://example.com/', false],
          ['javascript:alert(1)', false], ['<img src=x onerror=alert(1)>', false],
          ['/inicio.html?publicacao=post-1&x=2', false]]) {
          const actual = await page.locator('#text').evaluate((node, value) => {
            node.textContent = value;
            window.DokePublicationLink.render(node);
            return [node.querySelector('a')?.href || '', node.textContent, node.querySelectorAll('img').length];
          }, text);
          assert.deepEqual(actual, linked ? [origin + '/inicio.html?publicacao=post-1', 'Abrir publicação', 0] : ['', text, 0]);
        }
        console.log(engine.name(), width, 'PASS');
      } finally { await browser.close(); }
    }
  } finally { server.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
