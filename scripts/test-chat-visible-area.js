'use strict';
// A conversa usa a área que a pessoa vê: teclado do celular e tela em pé do iPad, na página real.
// Os dados simulam o banco; nada sai deste computador. SHOTS=<pasta> guarda as imagens.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const id = (n) => `aaaaaaa${n}-1111-4111-8111-111111111111`;
const CLIENT = id(1), PRO = id(2), ORDER = id(3), CONV = id(4);
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const at = (minute) => new Date(Date.UTC(2026, 11, 23, 15, minute)).toISOString();
const messages = Array.from({ length: 24 }, (_, n) => ({ id: `aaaaaaa5-1111-4111-8111-${String(n).padStart(12, '0')}`, conversation_id: CONV, sender_id: n % 2 ? PRO : CLIENT, message_type: 'text', body: `Mensagem ${n + 1}`, status: 'sent', metadata: {}, created_at: at(n), updated_at: at(n) }));
const tables = {
  orders: [{ id: ORDER, external_id: ORDER, client_id: CLIENT, professional_id: PRO, title: 'Pintura de residências', description: 'Pintar a sala.', status: 'in_progress', city: 'Salvador', state: 'BA', metadata: {}, created_at: at(0), updated_at: at(0) }],
  conversations: [{ id: CONV, external_id: CONV, order_id: ORDER, client_id: CLIENT, professional_id: PRO, status: 'active', metadata: {}, created_at: at(0), last_message_at: at(40), linked_order: { id: ORDER, client_id: CLIENT, professional_id: PRO, title: 'Pintura de residências', status: 'in_progress', metadata: {}, budgets: [] } }],
  payments: [{ id: id(7), order_id: ORDER, client_id: CLIENT, professional_id: PRO, amount: 260, amount_cents: 26000, status: 'held', created_at: at(1), updated_at: at(1) }],
  messages,
  user_profiles: [{ user_id: CLIENT, username: 'ana' }, { user_id: PRO, username: 'carlos' }],
  users: [{ id: PRO, name: 'Carlos', role: 'professional', status: 'active', account_status: 'active' }]
};

// O teclado encolhe só a área visível; a página continua do mesmo tamanho.
const keyboardFake = () => {
  const area = new EventTarget();
  let keyboard = null;
  Object.defineProperties(area, {
    width: { get: () => innerWidth }, height: { get: () => keyboard?.height ?? innerHeight },
    offsetTop: { get: () => keyboard?.top ?? 0 }, offsetLeft: { get: () => 0 }, scale: { get: () => 1 }
  });
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: area });
  window.__keyboard = (next) => { keyboard = next; area.dispatchEvent(new Event('resize')); };
};

const fake = ({ me, tables }) => {
  localStorage.setItem('doke.auth.session.v1', JSON.stringify({ user: { id: me.id, name: me.name, role: me.role }, token: 'x', expiresAt: Date.now() + 9e9 }));
  const user = { id: me.id, email: 'x@exemplo.test', app_metadata: { role: me.role }, user_metadata: { name: me.name }, created_at: '2026-01-01' };
  const session = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, user };
  const query = (name) => {
    let rows = (tables[name] || []).slice(); let one = false;
    const proxy = new Proxy({}, { get: (_t, key) => {
      if (key === 'then') return (ok, no) => new Promise((done) => setTimeout(done, name === 'conversations' ? window.__slow || 0 : 0)).then(() => ({ data: one ? rows[0] || null : JSON.parse(JSON.stringify(rows)), error: null, count: rows.length })).then(ok, no);
      return (column, value) => {
        if (key === 'eq' && rows.length && column in rows[0]) rows = rows.filter((row) => String(row[column]) === String(value));
        if (key === 'in' && rows.length && column in rows[0]) rows = rows.filter((row) => value.includes(row[column]));
        if (key === 'single' || key === 'maybeSingle') one = true;
        return proxy;
      };
    } });
    return proxy;
  };
  const channel = { on: () => channel, subscribe: () => channel, unsubscribe() {}, track() {}, send() {} };
  const client = {
    auth: { getSession: async () => ({ data: { session }, error: null }), getUser: async () => ({ data: { user }, error: null }), refreshSession: async () => ({ data: { session, user }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    from: query, rpc: () => query('_'), channel: () => channel, removeChannel() {}, functions: { invoke: async () => ({ data: null, error: null }) },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) }
  };
  window.supabase = { createClient: () => client };

};

const read = () => {
  const box = (selector) => { const node = [...document.querySelectorAll(selector)].find((item) => item.getClientRects().length); if (!node) return null; const r = node.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: r.height }; };
  const list = [...document.querySelectorAll('.messages-thread__body, .community-room-thread__body')].find((item) => item.getClientRects().length);
  const input = [...document.querySelectorAll('.doke-chat-composer__input')].find((item) => item.getClientRects().length);
  return {
    header: box('.messages-thread__header, .community-room-thread__header'),
    composer: box('.doke-chat-composer'),
    card: box('.messages-order-card'),
    list: list && { scrolls: list.scrollHeight > list.clientHeight + 4, fromEnd: list.scrollHeight - list.scrollTop - list.clientHeight },
    font: input ? parseFloat(getComputedStyle(input).fontSize) : 0
  };
};

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const failures = [];
  const check = (ok, message) => { if (!ok) failures.push(message); };
  const openPage = async (width, height, userAgent) => {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, locale: 'pt-BR', ...(userAgent ? { userAgent } : {}) });
    await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await context.addInitScript(fake, { me: { id: PRO, name: 'Carlos', role: 'professional' }, tables });
    await context.addInitScript(keyboardFake);
    return { context, page: await context.newPage() };
  };
  const ready = async (page) => {
    await page.locator('.messages-order-card').waitFor({ timeout: 15000 });
    await page.waitForTimeout(700);
  };
  const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
  const typing = async (name, page, height) => {
    const closed = await page.evaluate(read);
    check(closed.composer && Math.abs(closed.composer.bottom - height) <= 24, `${name}: campo longe do rodapé (${closed.composer?.bottom} de ${height})`);
    check(closed.font >= 16, `${name}: fonte do campo ${closed.font}px`);
    const keyboard = { height: Math.round(height * 0.5), top: 90 };
    const limit = keyboard.top + keyboard.height;
    await page.locator('.doke-chat-composer__input:visible').focus();
    // O iPhone só deixa a página parada se o campo começar invisível; o efeito em si só existe no aparelho.
    check(await page.locator('.doke-chat-composer__input:visible').evaluate((node) => getComputedStyle(node).animationName) === 'doke-chat-field-focus', `${name}: o campo não começa invisível ao receber o toque`);
    await page.evaluate((next) => window.__keyboard(next), keyboard);
    await page.waitForTimeout(300);
    const open = await page.evaluate(read);
    await shot(page, `${name}_teclado`);
    check(open.composer && open.composer.bottom <= limit + 1 && open.composer.bottom >= limit - 24, `${name}: campo não está colado no teclado (${open.composer?.bottom}, teclado em ${limit})`);
    check(open.header && Math.abs(open.header.top - keyboard.top) <= 2, `${name}: cabeçalho fora do topo visível (${open.header?.top})`);
    check(!open.card, `${name}: cartão do pedido continua aberto`);
    await page.evaluate(() => window.__keyboard(null));
    await page.waitForTimeout(300);
    const after = await page.evaluate(read);
    check(after.composer && Math.abs(after.composer.bottom - closed.composer.bottom) <= 1, `${name}: não voltou ao fechar o teclado`);
    return closed;
  };
  // O texto quebra linha, o campo cresce até um limite, o emoji não cobre nada e tudo volta depois do envio.
  const grows = async (name, page) => {
    const input = page.locator('.doke-chat-composer__input:visible');
    const measure = () => input.evaluate((node) => {
      const style = getComputedStyle(node), box = node.getBoundingClientRect(), field = node.closest('.doke-chat-composer__field').getBoundingClientRect();
      const emoji = node.closest('form').querySelector('[class*="emoji"]:is(button)')?.getBoundingClientRect();
      return { height: box.height, inside: box.top >= field.top - 1 && box.bottom <= field.bottom + 1, sideways: node.scrollWidth - node.clientWidth, hidden: node.scrollHeight - node.clientHeight, covered: emoji && emoji.width ? box.right - parseFloat(style.paddingRight) - emoji.left : 0 };
    });
    const type = async (text) => { await input.fill(text); await page.waitForTimeout(200); return measure(); };
    const one = await type('Oi');
    const sentence = 'Uma mensagem comprida, para explicar o serviço. ';
    const three = await type(sentence.repeat(name.includes('390') ? 1 : 4));
    check(three.height > one.height + 15, `${name}: o campo não cresce (${one.height} → ${three.height})`);
    check(three.sideways <= 1 && three.hidden <= 2 && three.inside, `${name}: texto escondido (lado ${three.sideways}, baixo ${three.hidden}, dentro ${three.inside})`);
    check(three.covered <= 1, `${name}: emoji sobre o texto (${three.covered})`);
    const many = await type('linha\n'.repeat(14));
    check(many.height <= 140 && many.hidden > 0 && many.inside, `${name}: sem limite de altura (${many.height})`);
    await input.evaluate((node) => node.form.reset());
    await page.waitForTimeout(200);
    check(Math.abs((await measure()).height - one.height) <= 1, `${name}: não voltou ao tamanho depois do envio`);
  };
  // O iPhone empurra a página ao abrir o teclado e não a devolve sozinho.
  const pushed = async (name, page) => {
    await page.evaluate(() => {
      for (const node of [document.documentElement, document.body]) for (const [name, value] of [['overflow', 'visible'], ['height', 'auto'], ['position', 'static']]) node.style.setProperty(name, value, 'important');
      const spacer = document.documentElement.appendChild(document.createElement('div')); spacer.style.height = '2000px';
    });
    await page.locator('.doke-chat-composer__input:visible').focus();
    const push = () => page.evaluate(() => window.scrollTo({ top: 180, behavior: 'instant' }));
    await push();
    check(await page.evaluate(() => window.scrollY) > 0, `${name}: a simulação não empurrou a página`);
    await page.evaluate(() => window.__keyboard({ height: 420, top: 0 }));
    await page.waitForTimeout(300);
    check(await page.evaluate(() => window.scrollY) === 0, `${name}: página continua empurrada com o teclado aberto`);
    await push();
    await page.evaluate(() => window.__keyboard(null));
    await page.waitForTimeout(500);
    check(await page.evaluate(() => window.scrollY) === 0, `${name}: página não voltou ao fechar o teclado`);
  };
  try {
    {
      const { context, page } = await openPage(390, 844);
      await page.goto(`${base}/mensagens.html?conversation=${CONV}`);
      await ready(page);
      await page.evaluate(() => { const list = document.querySelector('.messages-thread__body'); list.scrollTop = list.scrollHeight; });
      const first = await typing('conversa 390', page, 844);
      check(first.list?.scrolls, 'conversa 390: a lista não rola');
      await page.evaluate((next) => window.__keyboard(next), { height: 420, top: 90 });
      await page.waitForTimeout(300);
      check((await page.evaluate(read)).list?.fromEnd < 40, 'conversa 390: últimas mensagens escondidas');
      await page.evaluate(() => window.__keyboard(null));
      await grows('conversa 390', page);
      await pushed('conversa 390', page);
      await context.close();
    }
    {
      const { context, page } = await openPage(390, 844);
      // Sem uma comunidade de verdade a página volta à lista; aqui só a disposição da sala é medida.
      await context.route(/assets\/js\/.*communit|assets\/js\/.*comunidade/, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await context.route(/\/comunidade\.html/, (route) => route.abort());
      await page.goto(`${base}/comunidade-interna.html`);
      await page.waitForTimeout(2500);
      await page.evaluate(() => {
        for (const node of [document.documentElement, document.body]) node.classList.add('chat-room-mobile-open', 'community-room-thread-is-open');
        document.body.classList.add('communities-page-shell');
        document.querySelector('[data-community-room-pending]')?.remove();
        document.body.dataset.dataState = 'ready';
        document.documentElement.removeAttribute('data-auth-route-decision');
        document.querySelectorAll('.doke-auth-access-state').forEach((node) => node.remove());
        const room = document.querySelector('[data-community-room]'); room.hidden = false; room.dataset.mobileView = 'thread';
        document.querySelectorAll('[data-community-composer], [data-community-composer-input]').forEach((node) => { node.hidden = false; node.disabled = false; });
      });
      await page.waitForTimeout(300);
      await shot(page, 'comunidade_390');
      await typing('comunidade 390', page, 844);
      await grows('comunidade 390', page);
      await pushed('comunidade 390', page);
      await context.close();
    }
    // Um aviso que chega durante o carregamento não pode deixar a tela "Selecione uma conversa".
    for (const [name, url] of [['pelo link', `conversation=${CONV}`], ['pelo pedido', `order=${ORDER}`]]) {
      const { context, page } = await openPage(390, 844);
      await context.addInitScript(() => { window.__slow = 1500; });
      await page.goto(`${base}/mensagens.html?${url}`);
      await page.waitForFunction(() => document.querySelector('[data-messages-page]')?.dataset.messagesReady === 'initializing');
      await page.waitForTimeout(700);
      const loading = await page.locator('[data-messages-thread-empty]').innerText().catch(() => '');
      check(!/Selecione uma conversa/.test(loading), `${name}: pede para selecionar enquanto carrega`);
      await page.evaluate(() => document.dispatchEvent(new CustomEvent('doke:order-dispute-synced')));
      await page.waitForTimeout(4000);
      await shot(page, `aviso_${url.split('=')[0]}`);
      check(await page.locator('.messages-order-card').isVisible() && await page.locator('.doke-chat-composer__input').isVisible(), `${name}: a conversa pedida não abriu`);
      await context.close();
    }
    // A janela de proposta fica no meio da tela, e inteira acima do teclado.
    {
      const { context, page } = await openPage(390, 844);
      await page.goto(`${base}/mensagens.html?conversation=${CONV}`);
      await ready(page);
      await page.evaluate(() => document.querySelector('dialog.charge-modal').showModal());
      const gaps = () => page.locator('.charge-modal__surface').evaluate((node) => { const box = node.getBoundingClientRect(); return { top: box.top, bottom: box.bottom }; });
      await page.waitForTimeout(600);
      const closed = await gaps();
      await shot(page, 'proposta_390');
      check(Math.abs(closed.top - (844 - closed.bottom)) <= 4, `proposta 390: fora do centro (${closed.top} em cima, ${844 - closed.bottom} embaixo)`);
      await page.locator('dialog.charge-modal input:visible').first().focus();
      await page.evaluate(() => window.__keyboard({ height: 420, top: 0 }));
      await page.waitForTimeout(400);
      const open = await gaps();
      await shot(page, 'proposta_390_teclado');
      check(open.top >= 0 && open.bottom <= 421, `proposta 390: atrás do teclado (${open.top} a ${open.bottom}, teclado em 420)`);
      await context.close();
    }
    for (const way of ['direto', 'pela navegação']) {
      const { context, page } = await openPage(820, 1180, IPAD);
      if (way === 'direto') await page.goto(`${base}/mensagens.html?conversation=${CONV}`);
      else {
        await page.goto(`${base}/pedidos.html`);
        await page.waitForFunction(() => window.DokeNavigate);
        await page.waitForTimeout(1200);
        await page.evaluate((url) => window.DokeNavigate(url), `/mensagens.html?conversation=${CONV}`);
      }
      await ready(page);
      await shot(page, `ipad_${way === 'direto' ? 'direto' : 'navegacao'}`);
      const state = await page.evaluate(read);
      check(state.composer && state.composer.bottom <= 1181 && state.composer.bottom >= 1180 - 40, `iPad em pé (${way}): campo não está no rodapé (${state.composer?.bottom} de 1180)`);
      check(state.list?.scrolls, `iPad em pé (${way}): a lista não rola`);
      await grows(`iPad em pé (${way})`, page);
      await context.close();
    }
    assert.deepEqual(failures, []);
    console.log('PASS conversa na área visível: celular com teclado e iPad em pé');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message); process.exit(1); });
