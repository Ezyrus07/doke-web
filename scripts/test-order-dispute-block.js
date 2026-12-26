'use strict';
// Contestação nos detalhes: um bloco só, um botão de conversa e uma só rolagem, na página real.
// Os dados simulam o banco; nada sai deste computador. SHOTS=<pasta> guarda as imagens.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const id = (n) => `aaaaaaa${n}-1111-4111-8111-111111111111`;
const CLIENT = id(1), PRO = id(2);
const at = (minute) => new Date(Date.UTC(2026, 11, 23, 15, minute)).toISOString();
const ORDER = id(3);
const order = { id: ORDER, external_id: ORDER, client_id: CLIENT, professional_id: PRO, title: 'Pintura de residências', description: 'Pintar a sala e dois quartos, com massa corrida.', city: 'Salvador', state: 'BA', metadata: {}, created_at: at(0), updated_at: at(20) };
const dispute = { id: id(6), order_id: ORDER, client_id: CLIENT, professional_id: PRO, reason: 'Serviço incompleto', description: 'Faltou pintar uma parede da sala e o acabamento perto das janelas ficou manchado.', professional_response: 'Voltei no sábado e terminei a parede.', response_at: at(30), created_at: at(20), updated_at: at(40) };
const CASES = {
  devolvido: { status: 'cancelled', dispute: { ...dispute, status: 'refunded', resolution: 'refund_client', resolved_at: at(40) }, result: 'Reembolsado ao cliente' },
  liberado: { status: 'completed', dispute: { ...dispute, reason: 'O profissional abandonou o serviço. Saiu no meio.', description: 'service_abandoned', status: 'released', resolution: 'release_professional', resolved_at: at(40) }, result: 'Encerrado após análise' },
  analise: { status: 'disputed', dispute: { ...dispute, status: 'under_review' }, result: 'Em análise' }
};
const tables = {
  budgets: [{ id: id(9), order_id: ORDER, professional_id: PRO, amount_cents: 26000, currency: 'BRL', status: 'accepted', created_at: at(1) }],
  payments: [{ id: id(7), order_id: ORDER, client_id: CLIENT, professional_id: PRO, amount: 260, gross_amount: 260, amount_cents: 26000, gross_amount_cents: 26000, status: 'refunded', created_at: at(2), updated_at: at(40) }],
  user_profiles: [{ user_id: CLIENT, username: 'ana' }, { user_id: PRO, username: 'carlos' }],
  users: [{ id: CLIENT, name: 'Ana', role: 'client', status: 'active', account_status: 'active' }]
};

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
  const channel = { on: () => channel, subscribe: () => channel, unsubscribe() {}, track() {}, send() {} };
  const client = {
    auth: { getSession: async () => ({ data: { session }, error: null }), getUser: async () => ({ data: { user }, error: null }), refreshSession: async () => ({ data: { session, user }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    from: query, rpc: () => query('_'), channel: () => channel, removeChannel() {}, functions: { invoke: async () => ({ data: null, error: null }) },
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
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const failures = [];
  const check = (ok, message) => { if (!ok) failures.push(message); };
  try {
    for (const [name, example] of Object.entries(CASES)) for (const [width, height] of [[390, 844], [820, 1180], [1180, 820]]) {
      const size = `${name} ${width}x${height}`;
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, timezoneId: 'America/Sao_Paulo', locale: 'pt-BR' });
      await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await context.addInitScript(fake, { me: { id: CLIENT, name: 'Ana', role: 'client' }, tables: { ...tables, orders: [{ ...order, status: example.status }], payment_disputes: [example.dispute] } });
      const page = await context.newPage();
      await page.goto(`${base}/pedidos.html`);
      await page.locator('.orders-list .order-card:visible').first().waitFor({ timeout: 15000 });
      // O staging lê a contestação pela API; aqui ela responde no mesmo formato.
      await page.evaluate((row) => {
        const wallet = window.Doke.services.wallet;
        window.Doke.services.wallet = { ...wallet, getWalletProviderStatus: () => ({ walletApiActive: true }), listDisputes: async () => [{ id: row.id, orderId: row.order_id, reason: row.reason, description: row.description, status: row.status, professionalResponse: row.professional_response, resolution: row.resolution || '', resolvedAt: row.resolved_at || '' }] };
      }, example.dispute);
      // Pedido sem anexos: a pasta responde vazia, como no servidor.
      await page.evaluate(() => { window.Doke.repositories.attachments = { ...window.Doke.repositories.attachments, listOrderFiles: async () => [] }; });
      await page.locator('.orders-list .order-card:visible [data-order-open="details"]').first().click({ timeout: 15000 });
      await page.locator('[data-detail-dispute-section]:visible').waitFor({ timeout: 8000 });
      await page.waitForTimeout(900);
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `contestacao_${name}_${width}.png`) });
      const block = await page.locator('[data-detail-dispute-section]').evaluate((node) => ({ text: node.innerText, border: getComputedStyle(node).borderLeftWidth }));
      check(!/service_abandoned/.test(block.text), `${size}: aparece o código do motivo`);
      check(block.border === '0px', `${size}: bloco com contorno (${block.border})`);
      check(!await page.locator('[data-detail-attachments-section]').isVisible(), `${size}: coluna de anexos vazia`);
      const state = await page.evaluate(() => {
        const section = document.querySelector('[data-detail-dispute-section]');
        const layer = section.closest('[role="dialog"], dialog, .orders-detail-layer');
        const visible = (node) => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden';
        const all = [...layer.querySelectorAll('*')].filter(visible);
        return {
          text: layer.innerText.replace(/\s+/g, ' '),
          block: section.innerText.replace(/\s+/g, ' '),
          chat: all.filter((node) => node.matches('button, a') && node.innerText.trim() === 'Abrir conversa').length,
          scrollers: all.filter((node) => /auto|scroll/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight + 1).length,
          cut: all.filter((node) => getComputedStyle(node).overflowY === 'hidden' && node.scrollHeight > node.clientHeight + 2 && node.clientHeight > 40).map((node) => String(node.className)).slice(0, 3)
        };
      });
      const times = (word) => state.text.split(word).length - 1;
      check(times(example.result) === 1, `${size}: "${example.result}" aparece ${times(example.result)} vezes`);
      for (const part of [example.result, /R\$\s260,00/, ...(name === 'liberado' ? ['abandonou o serviço', 'Saiu no meio'] : ['Serviço incompleto', 'Faltou pintar uma parede']), 'Voltei no sábado']) check(part instanceof RegExp ? part.test(state.block) : state.block.includes(part), `${size}: o bloco não mostra ${part}`);
      if (name !== 'analise') check(/Decidido em 23\/12\/2026/.test(state.block), `${size}: sem a data da decisão`);
      else check(!state.block.includes('Decidido em'), `${size}: data de decisão antes de decidir`);
      check(state.chat === 1, `${size}: ${state.chat} botões "Abrir conversa"`);
      check(state.scrollers <= 1, `${size}: ${state.scrollers} rolagens`);
      check(!state.cut.length, `${size}: conteúdo cortado em ${state.cut}`);
      await context.close();
    }
    // Contestação decidida a favor do profissional: a lista pergunta ao servidor, não diz "Concluído" e mantém Avaliar.
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'pt-BR' });
      await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await context.addInitScript(fake, { me: { id: CLIENT, name: 'Ana', role: 'client' }, tables: { ...tables, orders: [{ ...order, status: 'completed' }], payment_disputes: [], reviews: [] } });
      const page = await context.newPage();
      await page.goto(`${base}/pedidos.html`);
      await page.locator('.orders-list .order-card:visible').first().waitFor({ timeout: 15000 });
      await page.evaluate((row) => {
        const wallet = window.Doke.services.wallet;
        window.Doke.services.wallet = { ...wallet, getWalletProviderStatus: () => ({ walletApiActive: true }), listDisputes: async () => [row] };
        document.dispatchEvent(new CustomEvent('doke:wallet-dispute-resolved'));
      }, { id: dispute.id, orderId: ORDER, status: 'released', resolution: 'release_professional', reason: dispute.reason });
      await page.waitForTimeout(1500);
      const card = await page.locator('.orders-list .order-card:visible').first().innerText();
      check(card.includes('Encerrado após análise') && !card.includes('Concluído'), `lista liberada: selo errado (${card.split('\n')[0]})`);
      check(card.includes('Avaliar'), 'lista liberada: sumiu o Avaliar');
      await context.close();
    }
    assert.deepEqual(failures, []);
    console.log('PASS contestação nos detalhes: um bloco só');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message); process.exit(1); });
