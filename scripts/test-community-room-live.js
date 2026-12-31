'use strict';
// Sala de comunidade no celular: esqueleto, microfone no lugar de publicar, "online", "digitando" e "gravando".
// Canal simulado; nada sai deste computador.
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
    from: query, rpc: (name, args) => window.__rpc && window.__rpc[name] !== undefined ? new Promise((ok) => setTimeout(() => ok({ data: JSON.parse(JSON.stringify(window.__rpc[name])), error: null }), window.__slow || 0)) : name === 'peer_last_seen' ? Promise.resolve({ data: window.__seen || null, error: null })
      : name === 'touch_last_seen' ? Promise.resolve({ data: null, error: null }) : query('_'), channel: (topic, options) => { if (!topic.startsWith('doke:community:')) return silent; window.__topic = topic; window.__private = options.config.private; return channel; }, removeChannel() {}, functions: { invoke: async () => ({ data: null, error: null }) },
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
  const C = id(6);
  const rpc = {
    list_communities: [{ id: C, name: 'Moradores do Centro', description: 'Vizinhos', category: 'vizinhanca', city: 'São Paulo', state: 'SP', visibility: 'public', member_count: 12, is_member: true, my_role: 'member', created_at: at }],
    list_community_channels: [{ id: id(7), name: 'Publicações', is_default: true, read_only: false, unread_count: 0 },
      { id: id(9), name: 'Compartilhados', is_default: false, read_only: false, unread_count: 0 }],
    list_community_posts: [{ id: id(8), community_id: C, channel_id: id(9), author_id: PRO, author_name: 'Carlos', author_username: 'carlos',
      body: 'https://staging.example/inicio.html?publicacao=publicacao-1', created_at: at, can_delete: false }],
    list_community_members: [{ user_id: CLIENT, username: 'ana', role: 'member' }, { user_id: PRO, username: 'carlos', role: 'member' }],
    my_community_permissions: [], list_community_member_roles: [], community_service_category: '', list_community_events: [], list_community_recommendations: []
  };
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'pt-BR' });
  await context.route((url) => !url.href.startsWith(base), (route) => route.abort());
  await context.addInitScript(fake, { me: { id: CLIENT, name: 'Ana', role: 'client' }, tables: {} });
  await context.addInitScript((r) => { window.__rpc = r; window.__slow = 600; }, rpc);
  await context.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => ({ getTracks: () => [{ stop() {} }] });
    window.MediaRecorder = class { constructor() { this.state = 'inactive'; } start() { this.state = 'recording'; } stop() { this.state = 'inactive'; } addEventListener() {} static isTypeSupported() { return true; } };
  });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + '/comunidade.html?c=' + C + '&canal=' + id(9), { waitUntil: 'commit' });
    // Por link: o que aparece primeiro é o formato da sala, não a lista de comunidades.
    await page.locator('[data-community-room-skeleton]').waitFor({ state: 'visible' });
    const meta = page.locator('[data-community-room-meta]');
    await meta.waitFor({ state: 'visible', timeout: 15000 });
    await page.locator('[data-community-room-skeleton]').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('[data-channel-id="' + id(9) + '"]').first().getAttribute('aria-current'), 'page');
    assert.equal(await page.getByRole('link', { name: 'Abrir publicação' }).getAttribute('href'), base + '/inicio.html?publicacao=publicacao-1');
    await page.waitForFunction(() => window.__topic);
    assert.equal(await page.evaluate(() => window.__topic), 'doke:community:' + C + ':ephemeral');
    assert.equal(await page.evaluate(() => window.__private), true);

    // Contagem por pessoa, sem contar a mim.
    await page.evaluate(([me, other]) => { window.__peers = { a: [{ connectionId: 'a', userId: other }], b: [{ connectionId: 'b', userId: other }], c: [{ connectionId: 'c', userId: me }] }; window.__emit('presence:sync'); }, [CLIENT, PRO]);
    assert.equal(await meta.textContent(), '12 membros · 1 online');
    const beat = (kind, active) => page.evaluate(([conversationId, userId, kind, active]) => window.__emit('broadcast:typing', { conversationId, userId, connectionId: 'a', kind, active, expiresAt: Date.now() + 6000 }), [C, PRO, kind, active]);
    await beat('text', true);
    assert.equal(await meta.textContent(), '@carlos está digitando…');
    await beat('audio', true);
    assert.equal(await meta.textContent(), '@carlos está gravando áudio…');
    await beat('audio', false);
    assert.equal(await meta.textContent(), '12 membros · 1 online');

    const send = page.locator('[data-community-post-form] [type="submit"]');
    assert.equal(await send.getAttribute('aria-label'), 'Gravar áudio');
    await page.locator('#community-post-body').fill('Oi');
    assert.equal(await send.getAttribute('aria-label'), 'Publicar');
    assert.equal(await page.evaluate(() => window.__log.at(-1).active), true, 'digitar avisa os outros');
    await page.locator('#community-post-body').fill('');
    await send.click();
    await page.locator('[data-community-post-audio-draft]').waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => window.__log.at(-1).kind), 'audio');
    await page.locator('[data-community-post-audio-cancel]').click();
    assert.equal(await page.evaluate(() => window.__log.at(-1).active), false);
    assert.equal(await send.getAttribute('aria-label'), 'Gravar áudio');

    // Sem permissão no canal: a sala segue normal, sem contagem nem aviso.
    const refused = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'pt-BR' });
    await refused.route((url) => !url.href.startsWith(base), (route) => route.abort());
    await refused.addInitScript(fake, { me: { id: CLIENT, name: 'Ana', role: 'client' }, tables: {} });
    await refused.addInitScript((r) => { window.__rpc = r; window.__refuse = true; }, rpc);
    const denied = await refused.newPage();
    denied.on('pageerror', (e) => errors.push(e.message));
    await denied.goto(base + '/comunidade.html?c=' + C);
    // No celular, quem é membro entra pela capa com a lista de chats; o chat abre ao tocar.
    const home = denied.locator('[data-community-sidebar]');
    const composer = denied.locator('#community-post-body');
    await home.waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(await composer.isVisible(), false, 'nenhum chat abre sozinho');
    assert.equal(await home.locator('[data-channel-id]').count(), 2, 'os chats aparecem na entrada');
    assert.match(await home.innerText(), /Moradores do Centro/);
    await home.locator('[data-channel-id="' + id(9) + '"]').click();
    await composer.waitFor({ state: 'visible' });
    assert.equal(await home.isVisible(), false);
    assert.match(denied.url(), new RegExp('canal=' + id(9)));
    await denied.locator('[data-community-room-back]').click();
    await home.waitFor({ state: 'visible' });
    assert.equal(await composer.isVisible(), false, 'a seta do chat volta para a entrada');
    assert.doesNotMatch(denied.url(), /canal=/);
    await home.locator('[data-channel-id="' + id(7) + '"]').click();
    await composer.waitFor({ state: 'visible' });
    await denied.goBack();
    await home.waitFor({ state: 'visible' });
    await home.locator('[data-community-sidebar-back]').click();
    await home.waitFor({ state: 'hidden' });
    assert.doesNotMatch(denied.url(), /[?&]c=/, 'da entrada volta para as comunidades');
    // Vindo da lista, o carregamento já tem o formato da entrada (capa e chats), não o de um chat.
    await denied.evaluate(() => { window.__slow = 1500; });
    await denied.locator('[data-community-open]').first().click();
    const loading = denied.locator('[data-community-room-skeleton]');
    await loading.waitFor({ state: 'visible' });
    assert.equal(await loading.getAttribute('data-shape'), 'home');
    assert.equal(await loading.locator('.community-room-skeleton__composer').isVisible(), false);
    await home.waitFor({ state: 'visible' });
    await denied.goto(base + '/comunidade.html?c=' + C);
    await home.locator('[data-channel-id="' + id(7) + '"]').click();
    await denied.locator('#community-post-body').waitFor({ state: 'visible', timeout: 15000 });
    assert.match(await denied.locator('[data-community-room-meta]').textContent(), /12 membros/);
    assert.doesNotMatch(await denied.locator('[data-community-room-meta]').textContent(), /online|digitando/);
    await refused.close();

    assert.deepEqual(errors, []);
    console.log('PASS community room live');
  } finally {
    await browser.close(); server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
