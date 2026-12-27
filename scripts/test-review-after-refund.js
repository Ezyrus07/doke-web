'use strict';
// Avaliação após reembolso: serviço que não aconteceu não oferece "Avaliar", em conversa e lista.
// Os dados simulam o banco; a permissão de verdade é a política de 20261223230000.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const id = (n) => `aaaaaaa${n}-1111-4111-8111-111111111111`;
const CLIENT = id(1), PRO = id(2), ORDER = id(3), CONV = id(4);

const at = (minute) => new Date(Date.UTC(2026, 11, 23, 15, minute)).toISOString();
const msg = (n, from, type, body, metadata = {}) => ({ id: id(5).replace(/.$/, n), conversation_id: CONV, sender_id: from, message_type: type, body, status: 'sent', metadata, created_at: at(n * 5), read_at: at(59) });
const hello = msg(1, CLIENT, 'text', 'Oi! Consegue vir na sexta?');
const proposal = msg(2, PRO, 'text', 'Proposta enviada: R$ 260,00 (À vista).');
const thanks = msg(3, CLIENT, 'text', 'Combinado, obrigada.');
const done = msg(4, PRO, 'completion_request', 'Serviço concluído. Confira e aprove para liberar o pagamento.');
const contest = msg(5, CLIENT, 'completion_contest', 'Contestação aberta: O serviço ficou incompleto.');
const reply = msg(6, PRO, 'completion_contest_response', 'Voltei no sábado e terminei a parede.');
const decided = msg(7, PRO, 'dispute_decision', 'Contestação encerrada.', { resolution: 'refund' });
const extra = msg(4, PRO, 'extra_charge', 'Cobrança enviada: R$ 50,00.');
const later = msg(8, CLIENT, 'text', 'Fico no aguardo.');
const dispute = (status, response) => ({ id: id(6), order_id: ORDER, client_id: CLIENT, professional_id: PRO, status, reason: 'O serviço ficou incompleto', description: 'Faltou pintar uma parede.', professional_response: response || null, metadata: {}, created_at: at(25), updated_at: at(30) });
const pay = (status) => ({ id: id(7), order_id: ORDER, client_id: CLIENT, professional_id: PRO, amount: 260, gross_amount: 260, amount_cents: 26000, gross_amount_cents: 26000, status, created_at: at(12), updated_at: at(12) });
const completion = (status) => ({ id: id(8), order_id: ORDER, message_id: done.id, status, evidence_path: null });

const PHASES = {
  proposta: { status: 'quoted', messages: [hello, proposal, later] },
  pago: { status: 'in_progress', messages: [hello, proposal, thanks], payments: [pay('held')] },
  cobranca: { status: 'in_progress', messages: [hello, proposal, thanks, extra], payments: [pay('held')], charges: [{ id: extra.id, order_id: ORDER, amount_cents: 5000, description: 'Material extra', installments: 1, status: 'sent' }] },
  concluido: { status: 'in_progress', messages: [hello, proposal, thanks, done, later], payments: [pay('held')], completions: [completion('requested')] },
  contestado: { status: 'disputed', messages: [hello, proposal, thanks, done, contest], payments: [pay('held')], completions: [completion('contested')], disputes: [dispute('open')] },
  respondido: { status: 'disputed', messages: [hello, proposal, thanks, done, contest, reply], payments: [pay('held')], completions: [completion('contested')], disputes: [dispute('under_review', reply.body)] },
  devolvido: { status: 'cancelled', messages: [hello, proposal, thanks, done, contest, reply, decided], payments: [pay('refunded')], completions: [completion('contested')], disputes: [dispute('refunded', reply.body)] },
  aprovado: { status: 'completed', messages: [hello, proposal, thanks, done], payments: [pay('released')], completions: [completion('approved')] }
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
  const only = process.env.ONLY;
  const CASES = [
    ['não realizado', 'Serviço não realizado', 'Ninguém fez o serviço.', false],
    ['não apareceu', 'O profissional não apareceu. Ninguém veio.', 'professional_absent', false],
    ['incompleto', 'Serviço incompleto', 'Faltou pintar uma parede.', true],
    ['abandonou', 'O profissional abandonou o serviço. Parou no meio.', 'service_abandoned', true]
  ];
  const failures = [];
  try {
    for (const [name, reason, description, allowed] of CASES) for (const role of ['client', 'professional']) {
      const client = role === 'client';
      const data = PHASES.devolvido;
      const row = { ...dispute('refunded', reply.body), reason, description, resolution: 'refund_client', resolved_at: at(45) };
      const order = { id: ORDER, external_id: ORDER, client_id: CLIENT, professional_id: PRO, title: 'Pintura de residências', description: 'Pintar a sala.', status: 'cancelled', city: 'Salvador', state: 'BA', created_at: at(0), updated_at: at(45), metadata: {} };
      const budget = { id: id(9), order_id: ORDER, professional_id: PRO, amount_cents: 26000, currency: 'BRL', status: 'accepted', created_at: at(10) };
      const tables = {
        orders: [order], budgets: [budget], messages: data.messages, payments: data.payments, order_completions: data.completions, payment_disputes: [row],
        conversations: [{ id: CONV, external_id: CONV, order_id: ORDER, client_id: CLIENT, professional_id: PRO, status: 'active', metadata: {}, created_at: at(0), last_message_at: at(40), linked_order: { ...order, budgets: [budget] } }],
        user_profiles: [{ user_id: CLIENT, username: 'ana' }, { user_id: PRO, username: 'carlos' }],
        users: [{ id: client ? CLIENT : PRO, name: client ? 'Ana' : 'Carlos', role, status: 'active', account_status: 'active' }]
      };
      const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, timezoneId: 'America/Sao_Paulo', locale: 'pt-BR' });
      await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await context.addInitScript(fake, { me: { id: client ? CLIENT : PRO, name: client ? 'Ana' : 'Carlos', role }, tables });
      const page = await context.newPage();
      const check = async (where, expected) => {
        const button = page.locator('button:visible', { hasText: /^Avaliar$/ });
        if (expected) await button.first().waitFor({ timeout: 8000 }).catch(() => {});
        else await page.waitForTimeout(2500);
        const found = await button.count() > 0;
        if (found !== expected) failures.push(`${name}/${role} ${where}: ${found ? 'oferece' : 'não oferece'} Avaliar`);
      };
      await page.goto(`${base}/mensagens.html?conversation=${CONV}`);
      await page.locator('.messages-order-card').waitFor({ timeout: 15000 });
      await check('conversa', allowed && client);
      if (!allowed && client) {
        await page.evaluate((order) => { window.DokeReview.ask(order); }, ORDER);
        await page.getByText('Avaliação indisponível').waitFor({ timeout: 8000 }).catch(() => failures.push(`${name}: a janela deixou avaliar`));
      }
      await page.goto(`${base}/pedidos.html${client ? '' : '?aba=vendas'}`);
      await page.locator('.orders-list .order-card').first().waitFor({ state: 'attached', timeout: 15000 });
      await page.evaluate((item) => {
        const wallet = window.Doke.repositories.wallet;
        window.Doke.repositories.wallet = { ...wallet, listDisputes: () => [{ id: item.id, orderId: item.order_id, status: 'reembolsado', reason: item.reason, reasonCode: item.description }] };
        document.dispatchEvent(new CustomEvent('doke:wallet-dispute-resolved'));
      }, row);
      await page.waitForTimeout(1500);
      const tab = page.getByRole('button', { name: 'Cancelados', exact: true });
      if (await tab.isVisible()) await tab.click();
      // A lista nunca ofereceu avaliação em pedido contestado; continua assim.
      await check('pedidos', false);
      await context.close();
    }
    assert.deepEqual(failures, []);
    console.log('PASS avaliação após reembolso: o motivo decide');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
