'use strict';
// “online agora” e “está digitando” na conversa, na página real e com o canal simulado.
// Nada sai deste computador. SHOTS=<pasta> guarda as imagens.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const id = (n) => `aaaaaaa${n}-1111-4111-8111-111111111111`;
const CLIENT = id(1), PRO = id(2), ORDER = id(3), CONV = id(4);

const fake = ({ me, tables }) => {
  localStorage.setItem('doke.auth.session.v1', JSON.stringify({ user: { id: me.id, name: me.name, role: me.role }, token: 'x', expiresAt: Date.now() + 9e9 }));
  const user = { id: me.id, email: 'x@exemplo.test', app_metadata: { role: me.role }, user_metadata: { name: me.name }, created_at: '2026-01-01' };
  const session = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, user };
  const query = (name) => {
    let rows = (tables[name] || []).slice(); let one = false;
    const proxy = new Proxy({}, { get: (_t, key) => {
      if (key === 'then') return (ok, no) => Promise.resolve({ data: one ? rows[0] || null : JSON.parse(JSON.stringify(rows)), error: null, count: rows.length }).then(ok, no);
      return (column, value) => {
        if (key === 'eq' && rows.length && column in rows[0]) rows = rows.filter((row) => String(row[column]) === String(value));
        if (key === 'in' && rows.length && column in rows[0]) rows = rows.filter((row) => value.includes(row[column]));
        if (key === 'single' || key === 'maybeSingle') one = true;
        return proxy;
      };
    } });
    return proxy;
  };
  const handlers = {};
  const channel = {
    on: (type, filter, handler) => { handlers[type + ':' + filter.event] = handler; return channel; },
    subscribe: (done) => { setTimeout(() => done(window.__refuse ? 'CHANNEL_ERROR' : 'SUBSCRIBED'), 0); return channel; },
    presenceState: () => window.__peers || {}, track: async () => 'ok', send: async (message) => { window.__sent = (window.__sent || 0) + 1; (window.__log = window.__log || []).push(message.payload); return 'ok'; }, unsubscribe() {}
  };
  const silent = { on: () => silent, subscribe: () => silent, unsubscribe() {} };
  window.__emit = (name, payload) => handlers[name]?.({ payload });
  const client = {
    auth: { getSession: async () => ({ data: { session }, error: null }), getUser: async () => ({ data: { user }, error: null }), refreshSession: async () => ({ data: { session, user }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    from: query, rpc: (name) => name === 'peer_last_seen' ? Promise.resolve({ data: window.__seen || null, error: null })
      : name === 'touch_last_seen' ? Promise.resolve({ data: null, error: null }) : query('_'), channel: (topic, options) => { if (!topic.startsWith('doke:conversation:')) return silent; window.__topic = topic; window.__private = options.config.private; return channel; }, removeChannel() {}, functions: { invoke: async () => ({ data: null, error: null }) },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) }
  };
  window.supabase = { createClient: () => client };

};

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const at = new Date().toISOString();
  const order = { id: ORDER, external_id: ORDER, client_id: CLIENT, professional_id: PRO, title: 'Pintura de residências', status: 'in_progress', created_at: at, updated_at: at, metadata: { clientName: 'Ana', professionalName: 'Carlos' } };
  const tables = {
    orders: [order],
    conversations: [{ id: CONV, external_id: CONV, order_id: ORDER, client_id: CLIENT, professional_id: PRO, status: 'active', metadata: {}, created_at: at, last_message_at: at, linked_order: order }],
    messages: [{ id: id(5), conversation_id: CONV, sender_id: PRO, message_type: 'text', body: 'Oi! Posso ir na sexta.', status: 'sent', metadata: {}, created_at: at },
      { id: id(9), conversation_id: CONV, sender_id: PRO, message_type: 'text', body: 'https://staging.example/inicio.html?publicacao=publicacao-1', status: 'sent', metadata: {}, created_at: at }],
    user_profiles: [{ user_id: CLIENT, username: 'ana' }, { user_id: PRO, username: 'carlos' }],
    users: [{ id: CLIENT, name: 'Ana', role: 'client', status: 'active', account_status: 'active' }]
  };
  try {
    for (const [width, height, mobile] of [[390, 844, true], [820, 1180, true], [1280, 800, false]]) {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile, locale: 'pt-BR' });
      await context.route((url) => !url.href.startsWith(base), (route) => route.abort());
      await context.addInitScript(fake, { me: { id: CLIENT, name: 'Ana', role: 'client' }, tables });
      const page = await context.newPage();
      await page.goto(base + '/mensagens.html?conversation=' + CONV);
      await page.waitForFunction(() => window.__topic);
      assert.equal(await page.getByRole('link', { name: 'Abrir publicação' }).getAttribute('href'), base + '/inicio.html?publicacao=publicacao-1');
      assert.equal(await page.evaluate(() => window.__topic), 'doke:conversation:' + CONV + ':ephemeral');
      assert.equal(await page.evaluate(() => window.__private), true, 'canal privado');
      const line = page.locator('[data-realtime-presence-line]');
      const typing = page.locator('[data-realtime-typing]');
      await page.waitForFunction(() => window.DokeMessagesPresence.getStatus().status === 'connected');
      assert.equal(await line.isVisible(), false, width + ': sem ninguém não aparece nada');

      await page.evaluate(() => { window.__peers = { b: [{ connectionId: 'b', visibility: 'visible' }] }; window.__emit('presence:sync'); });
      await line.waitFor({ state: 'visible' });
      assert.equal((await line.textContent()).trim(), 'online agora');

      const places = () => page.evaluate(() => ['[data-messages-composer]', '[data-thread-body]'].map((selector) => {
        const box = document.querySelector(selector).getBoundingClientRect();
        return [Math.round(box.top), Math.round(box.bottom)];
      }));
      const before = await places();
      await page.evaluate((conversationId) => window.__emit('broadcast:typing', { conversationId, connectionId: 'b', active: true, expiresAt: Date.now() + 5000 }), CONV);
      await typing.waitFor({ state: 'visible' });
      assert.deepEqual(await places(), before, width + ': o aviso não empurra nada ' + JSON.stringify([before, await places()]));
      assert.equal(await typing.evaluate((node) => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)', width + ': sem fundo próprio');
      assert.equal((await typing.textContent()).trim(), '@carlos está digitando…');
      const fits = await page.evaluate(() => {
        const box = (selector) => document.querySelector(selector).getBoundingClientRect();
        return box('[data-realtime-typing]').bottom <= box('[data-messages-composer]').top + 1
          && box('[data-messages-composer]').bottom <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth;
      });
      assert.ok(fits, width + ': o campo de envio continua inteiro na tela');
      if (process.env.SHOTS) await page.waitForTimeout(4000);
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/presenca-' + width + '.png' });

      await page.locator('[data-messages-composer-input]').fill('Pode sim');
      await page.waitForFunction(() => window.__sent > 0);

      const send = page.locator('[data-messages-composer] button[type="submit"]');
      const subtitle = page.locator('[data-thread-last-seen]');
      assert.equal(await send.getAttribute('aria-label'), 'Enviar mensagem', 'com texto, envia');
      await page.locator('[data-messages-composer-input]').fill('');
      assert.equal(await send.getAttribute('aria-label'), width <= 760 ? 'Gravar áudio' : 'Enviar mensagem');
      assert.equal(await send.locator('.composer-send__mic').isVisible(), width <= 760);
      assert.equal(await subtitle.isVisible(), width > 760, width + ': no celular o topo fica sem o serviço');
      if (width <= 760) {
        await page.evaluate(() => {
          navigator.mediaDevices.getUserMedia = async () => ({ getTracks: () => [] });
          window.MediaRecorder = class { static isTypeSupported() { return true; } constructor() { this.state = 'inactive'; } addEventListener() {} start() { this.state = 'recording'; } stop() { this.state = 'inactive'; } };
        });
        await page.evaluate(() => { window.__log = []; });
        await send.click();
        await page.locator('[data-messages-audio-draft]').waitFor({ state: 'visible' });
        await page.waitForTimeout(2300);
        const beats = await page.evaluate(() => window.__log.filter((item) => item.active && item.kind === 'audio').length);
        assert.ok(beats >= 2, 'o aviso de gravação se renova enquanto grava');
        assert.equal(await send.getAttribute('aria-label'), 'Enviar mensagem', 'gravando, o botão envia');
        await page.locator('[data-messages-audio-cancel]').click();
        await page.waitForFunction(() => window.__log.at(-1).active === false);
        await page.evaluate((conversationId) => { window.__peers = { b: [{ connectionId: 'b', visibility: 'visible' }] }; window.__emit('presence:sync'); window.__emit('broadcast:typing', { conversationId, connectionId: 'b', active: true, kind: 'audio', expiresAt: Date.now() + 5000 }); }, CONV);
        await page.waitForFunction(() => document.querySelector('[data-realtime-typing]').textContent.trim() === '@carlos está gravando áudio…');
        assert.equal(await send.getAttribute('aria-label'), 'Gravar áudio');
        if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/presenca-mic.png' });
      }

      // Saiu: fica o horário, nunca "offline". Sem horário guardado, nada aparece.
      await page.evaluate(() => { window.__peers = { b: [{ connectionId: 'b', visibility: 'hidden' }] }; window.__emit('presence:sync'); });
      await line.waitFor({ state: 'hidden' });
      await page.evaluate(() => { window.__seen = new Date(Date.now() - 600000).toISOString(); window.__peers = {}; window.__emit('presence:sync'); });
      await line.waitFor({ state: 'visible' });
      assert.match((await line.textContent()).trim(), /^visto por último (hoje|ontem) às \d{2}:\d{2}$/);
      await context.close();
    }

    // Chegando por link: esqueleto de conversa até ela aparecer, sem o branco no meio; link sem conversa avisa.
    for (const [target, expected] of [[CONV, '@carlos'], [id(9), 'Conversa indisponível']]) {
      const direct = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'pt-BR' });
      await direct.route((url) => !url.href.startsWith(base), (route) => route.abort());
      await direct.addInitScript(fake, { me: { id: CLIENT, name: 'Ana', role: 'client' }, tables });
      await direct.addInitScript(() => {
        window.__blank = 0;
        setInterval(() => {
          const root = document.querySelector('[data-messages-page]');
          if (root && /Abrindo conversa/.test(root.querySelector('.messages-thread')?.innerText || '') && getComputedStyle(root.querySelector('.messages-thread')).visibility !== 'hidden') window.__blank += 1;
        }, 20);
      });
      const visit = await direct.newPage();
      await visit.goto(base + '/mensagens.html?conversation=' + target);
      await visit.waitForFunction((text) => document.querySelector('[data-messages-page]')?.innerText.includes(text), expected, { timeout: 12000 });
      assert.equal(await visit.evaluate(() => window.__blank), 0, 'sem a tela em branco de abertura');
      await direct.close();
    }

    // Sem permissão no canal: a conversa funciona e nada aparece.
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'pt-BR' });
    await context.route((url) => !url.href.startsWith(base), (route) => route.abort());
    await context.addInitScript(fake, { me: { id: CLIENT, name: 'Ana', role: 'client' }, tables });
    await context.addInitScript(() => { window.__refuse = true; });
    const page = await context.newPage();
    await page.goto(base + '/mensagens.html?conversation=' + CONV);
    await page.waitForFunction(() => window.DokeMessagesPresence?.getStatus().status === 'error');
    assert.equal(await page.locator('[data-realtime-presence-line]').isVisible(), false);
    assert.equal(await page.locator('[data-realtime-typing]').isVisible(), false);
    assert.equal(await page.locator('[data-messages-composer-input]').isEditable(), true);
    await context.close();
  } finally {
    await browser.close();
    server.close();
  }
  console.log('PASS chat presence');
})().catch((error) => { console.error(error); process.exit(1); });
