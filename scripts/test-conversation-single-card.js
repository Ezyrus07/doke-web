'use strict';
// Um cartão por pedido na conversa: cada fase, como cliente e como profissional, na página real.
// Os dados simulam as linhas do banco; nada sai deste computador. SHOTS=<pasta> guarda as imagens.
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
  aceito: { status: 'cancelled', messages: [hello, proposal, thanks, done, contest, msg(6, PRO, 'completion_contest_response', 'Aceitei. O valor voltou para o cliente.')], payments: [pay('refunded')], completions: [completion('contested')], disputes: [{ ...dispute('refunded'), resolved_by: PRO }] },
  devolvido: { status: 'cancelled', messages: [hello, proposal, thanks, done, contest, reply, decided], payments: [pay('refunded')], completions: [completion('contested')], disputes: [dispute('refunded', reply.body)] },
  aprovado: { status: 'completed', messages: [hello, proposal, thanks, done], payments: [pay('released')], completions: [completion('approved')] }
};

// Conversas sem pedido de serviço: a de produto ou de aluguel mostra o item; a comum, nenhum cartão.
const DIRECT = { produto: { product: true, messages: [hello] }, aluguel: { rental: true, messages: [hello] }, retirada: { rental: true, paid: true, messages: [hello] }, direta: { product: false, messages: [hello] } };

const fake = ({ me, tables, slow, itemRead }) => {
  // O que a conversa mostrou pela metade enquanto carregava.
  window.__seen = { half: false, skeleton: false };
  // Cartão da lista que apareceu sem o nome do item.
  window.__bare = false;
  new MutationObserver(() => { window.__bare ||= Boolean(document.querySelector('.message-item[data-message-id]:not(:has(.message-item__service))')); }).observe(document, { subtree: true, childList: true });
  new MutationObserver(() => {
    const body = document.querySelector('[data-thread-body]');
    if (!body || !body.offsetParent) return;
    if (body.querySelector('.messages-hydration-skeleton__thread-body')) window.__seen.skeleton = true;
    else if (/Carregando\.\.\./.test(body.innerText)) window.__seen.half = true;
  }).observe(document, { subtree: true, childList: true });
  localStorage.setItem('doke.auth.session.v1', JSON.stringify({ user: { id: me.id, name: me.name, role: me.role }, token: 'x', expiresAt: Date.now() + 9e9 }));
  const user = { id: me.id, email: 'x@exemplo.test', app_metadata: { role: me.role }, user_metadata: { name: me.name }, created_at: '2026-01-01' };
  const session = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, user };
  window.__reads = [];
  const expectedParallelReads = itemRead ? new Set(['participant-handles', itemRead]) : null;
  let finishParallelReads;
  const parallelReads = new Promise((resolve) => { finishParallelReads = resolve; });
  const query = (name) => {
    let participantLookup = false;
    let rows = (tables[name] || []).slice(); let one = false;
    const proxy = new Proxy({}, { get: (_t, key) => {
      if (key === 'then') return (ok, no) => {
        const label = participantLookup ? 'participant-handles' : name;
        window.__reads.push([label, 'start']);
        if (expectedParallelReads?.delete(label) && !expectedParallelReads.size) finishParallelReads();
        // Simula uma leitura em andamento até as consultas independentes começarem.
        const pending = name === 'messages' && expectedParallelReads?.size
          ? new Promise((resolve) => {
            const timer = setTimeout(resolve, 5000);
            parallelReads.then(() => { clearTimeout(timer); resolve(); });
          })
          : new Promise((resolve) => setTimeout(resolve, name === slow ? 1500 : 0));
        return pending.then(() => {
          window.__reads.push([label, 'end']);
          return { data: one ? rows[0] || null : JSON.parse(JSON.stringify(rows)), error: null, count: rows.length };
        }).then(ok, no);
      };
      return (column, value) => {
        if (key === 'eq' && rows.length && column in rows[0]) rows = rows.filter((row) => String(row[column]) === String(value));
        if (key === 'in' && name === 'user_profiles' && column === 'user_id') participantLookup = true;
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
    from: query, rpc: (name) => query(name), channel: () => channel, removeChannel() {}, functions: { invoke: async () => ({ data: null, error: null }) },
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
  const results = {};
  const open = async (phase, role) => {
    const data = PHASES[phase] || DIRECT[phase];
    const client = role === 'client';
    const order = { id: ORDER, external_id: ORDER, client_id: CLIENT, professional_id: PRO, title: 'Pintura de residências', description: 'Pintar a sala.', status: data.status, city: 'Salvador', state: 'BA', created_at: at(0), updated_at: at(1), metadata: { clientName: 'Ana', professionalName: 'Carlos' } };
    const budget = { id: id(9), order_id: ORDER, professional_id: PRO, amount_cents: 26000, currency: 'BRL', status: data.status === 'quoted' ? 'sent' : 'accepted', created_at: at(10) };
    const tables = {
      orders: [order], budgets: [budget], messages: data.messages, payments: data.payments || [], order_completions: data.completions || [], order_charges: data.charges || [], payment_disputes: data.disputes || [],
      conversations: [{ id: CONV, external_id: CONV, order_id: ORDER, client_id: CLIENT, professional_id: PRO, status: 'active', metadata: {}, created_at: at(0), last_message_at: at(40), linked_order: { ...order, budgets: [budget] } }],
      user_profiles: [{ user_id: CLIENT, username: 'ana' }, { user_id: PRO, username: 'carlos' }],
      users: [{ id: client ? CLIENT : PRO, name: client ? 'Ana' : 'Carlos', role, status: 'active', account_status: 'active' }]
    };
    if (DIRECT[phase]) {
      tables.orders = [];
      tables.budgets = [];
      tables.conversations = [{ id: CONV, client_id: CLIENT, professional_id: PRO, order_id: null, status: 'active', metadata: {}, created_at: at(0), last_message_at: at(40) }];
      tables.product_orders = data.product ? [{ id: ORDER, conversation_id: CONV, buyer_id: CLIENT, seller_id: PRO, status: 'paid', refund_requested_at: at(20), items_cents: 1800, shipping_cents: 500, refund_reason: 'Chegou quebrado ou estragado.' }] : [];
      tables.products = data.rental ? [{ rental_day_cents: 3500, rental_week_cents: null, rental_month_cents: null }] : [];
      tables.product_order_items = [{ order_id: ORDER, product_id: null, name: 'Bolo de pote', quantity: 2, line: 1 }];
      tables.rental_requests = data.rental ? [{ id: ORDER, conversation_id: CONV, renter_id: CLIENT, owner_id: PRO, product_id: null, item_name: 'Furadeira',
        status: 'accepted', starts_on: '2099-01-05', ends_on: '2099-01-07', rent_cents: 7000, deposit_cents: 15000 }] : [];
      // Já pago e no dia: falta a retirada.
      if (data.paid) Object.assign(tables.rental_requests[0], { starts_on: '2026-01-05', paid_at: at(30) });
    }
    const context = await browser.newContext({ viewport: { width: Number(process.env.WIDTH) || 390, height: 844 }, hasTouch: true, isMobile: !process.env.WIDTH, timezoneId: 'America/Sao_Paulo', locale: 'pt-BR' });
    await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    const itemRead = { produto: 'product_orders', aluguel: 'sync_rentals' }[phase];
    await context.addInitScript(fake, {
      me: { id: client ? CLIENT : PRO, name: client ? 'Ana' : 'Carlos', role },
      tables,
      slow: phase === 'pago' && client ? 'payments' : itemRead ? 'product_order_items' : '',
      itemRead
    });
    const page = await context.newPage();
    // Sem a leitura de 8 em 8 segundos, só o aviso ao vivo pode trazer a mensagem nova.
    if (phase === 'direta') await page.addInitScript(() => { const every = window.setInterval.bind(window); window.setInterval = (run, ms, ...rest) => (ms === 8000 ? 0 : every(run, ms, ...rest)); });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${base}/mensagens.html?conversation=${CONV}`);
    const thread = page.locator('[data-thread-body]');
    const ready = phase === 'direta' ? thread.getByText('Oi! Consegue vir na sexta?', { exact: true }) : page.locator('.messages-order-card');
    await ready.waitFor({ timeout: 15000 });
    await page.waitForFunction(() => !/Carregando/.test(document.querySelector('[data-thread-body]')?.innerText || 'Carregando'), null, { timeout: 8000 });
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `chat_${phase}_${role}.png`) });
    // Tocar no nome, na foto ou em "Dados da conversa" no menu não sai da conversa: abre mídia e arquivos.
    if (phase === 'direta') {
      const stays = async (how) => {
        await page.locator('.messages-contact-panel').waitFor({ state: 'visible', timeout: 5000 });
        assert.match(page.url(), /mensagens\.html/, how + ': continua nas mensagens');
        await page.locator('[data-contact-close]').click();
      };
      for (const part of ['[data-thread-name]', '[data-thread-avatar]']) {
        await page.locator(part).click();
        await stays(part);
      }
      await page.locator('[data-thread-more-toggle]').click();
      await page.getByText('Dados da conversa', { exact: true }).click();
      await stays('menu');
    }
    // O balão é o próprio cartão: os cantos dos dois têm de bater, senão sobra uma ponta atrás.
    const corners = await page.evaluate(() => [...document.querySelectorAll('[data-thread-body] .message-bubble__charge')]
      .map((card) => [getComputedStyle(card.closest('.message-bubble--charge')).borderRadius, getComputedStyle(card).borderRadius])
      .filter(([bubble, card]) => bubble !== card || bubble.includes(' ')));
    assert.deepStrictEqual(corners, [], `${phase}/${role}: cartão sem os quatro cantos iguais`);
    const shadowed = await page.evaluate(() => [...document.querySelectorAll('[data-thread-body] .message-bubble__charge-pay')]
      .filter((button) => getComputedStyle(button).boxShadow !== 'none').map((button) => button.innerText));
    assert.deepStrictEqual(shadowed, [], `${phase}/${role}: botão do cartão com sombra`);
    const seen = await page.evaluate(() => window.__seen);
    const bare = await page.evaluate(() => window.__bare);
    if (phase === 'produto' || phase === 'aluguel') {
      const reads = await page.evaluate(() => window.__reads);
      const marker = (table, stage) => reads.findIndex(([name, action]) => name === table && action === stage);
      const messagesEnd = marker('messages', 'end');
      assert.ok(messagesEnd >= 0, phase + ': mensagens foram consultadas');
      for (const table of ['participant-handles', phase === 'produto' ? 'product_orders' : 'sync_rentals']) {
        const start = marker(table, 'start');
        assert.ok(start >= 0 && start < messagesEnd, phase + ': ' + table + ' inicia antes de as mensagens terminarem');
      }
    }
    results[`${phase}/${role}`] = await page.evaluate(() => {
      const body = document.querySelector('[data-thread-body]');
      const text = (node) => node.innerText.replace(/\s*\n\s*/g, ' | ').trim();
      return {
        cards: [...body.querySelectorAll('.message-bubble__charge')].map(text),
        lines: [...body.querySelectorAll('.message-event')].map(text),
        buttons: [...body.querySelectorAll('.message-bubble__charge button, .message-bubble__charge a, .messages-order-card > .messages-order-card__actions button')].filter((node) => !node.disabled).map(text),
        last: body.lastElementChild?.querySelector('.message-bubble__charge') ? 'card' : 'other',
        body: text(body),
        overflow: document.documentElement.scrollWidth > innerWidth
      };
    });
    const look = async (button, dialog) => {
      await page.locator(`.message-bubble ${button}`).click();
      const text = (await page.locator(dialog).innerText()).replace(/\s*\n\s*/g, ' | ');
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `chat_${phase}_${role}_janela.png`) });
      return text;
    };
    if (phase === 'respondido') results[`${phase}/${role}`].dialog = await look('[data-messages-open-order-detail]', '[data-messages-order-detail-layer]');
    if (phase === 'devolvido' && client) results[`${phase}/${role}`].dialog = await look('[data-message-receipt]', '[data-message-receipt-modal]');
    // Filtros da lista: a conversa aparece só no tipo dela.
    if (['pago', 'produto', 'aluguel', 'direta'].includes(phase)) {
      results[`${phase}/${role}`].filters = await page.evaluate(async (conversation) => {
        const shown = [];
        for (const key of ['orders', 'products', 'contacts']) {
          const button = document.querySelector(`[data-messages-filter="${key}"]`);
          button.click();
          await new Promise((done) => setTimeout(done, 300));
          if (!document.querySelector(`[data-message-id="${conversation}"]`).hidden) shown.push(key);
          button.click();
        }
        // Se a leitura dos pedidos de produto falhar, a lista continua funcionando.
        window.KontratProductOrders = { conversations: async () => { throw new Error('sem conexão'); } };
        document.querySelector('[data-messages-filter="all"]').click();
        await new Promise((done) => setTimeout(done, 300));
        return { shown, afterFailure: !document.querySelector(`[data-message-id="${conversation}"]`).hidden };
      }, CONV);
    }
    results[`${phase}/${role}`].errors = errors;
    results[`${phase}/${role}`].seen = seen;
    results[`${phase}/${role}`].bare = bare;
    if (DIRECT[phase]) Object.assign(results[`${phase}/${role}`], {
      product: await page.locator('[data-messages-product-context]').allInnerTexts(),
      serviceCard: await page.locator('[data-messages-order-context]').count(),
      buttons: (await page.locator('[data-messages-product-actions] button').allInnerTexts()).map((label) => label.replace(/\s+/g, ' ')),
      row: (await page.locator(`[data-message-id="${CONV}"]`).first().textContent()).replace(/\s+/g, ' '),
      canWrite: await page.locator('[data-messages-composer] textarea, [data-messages-composer] input[type="text"], .messages-composer textarea, .messages-composer input[type="text"]').first().isEnabled()
    });
    if (phase === 'aluguel' && client) {
      const box = page.locator('[data-messages-product-actions]');
      // Uma fileira só, sem sombra, com o mesmo tamanho de letra.
      results[`${phase}/${role}`].look = await box.evaluate((element) => [...element.querySelectorAll('button, a')].filter((node) => node.offsetParent).map((node) => {
        const style = getComputedStyle(node);
        return { label: node.textContent.trim(), back: style.backgroundColor, top: Math.round(node.getBoundingClientRect().top), size: style.fontSize, shadow: style.boxShadow };
      }));
      // O calendário abre já com o estilo dele.
      await box.getByRole('button', { name: 'Mudar data' }).click();
      results[`${phase}/${role}`].calendar = await box.locator('.rental-calendar__grid').evaluate((node) => getComputedStyle(node).display);
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `chat_${phase}_${role}_data.png`) });
    }
    if (phase === 'retirada' && client) {
      await page.locator('[data-messages-product-actions]').getByRole('button', { name: 'Recebi o item' }).click();
      const dialog = page.locator('.doke-chat-dialog, dialog[open]').filter({ hasText: 'Foto do item' }).first();
      results[`${phase}/${role}`].window = (await dialog.innerText()).replace(/\s*\n\s*/g, ' | ');
      // O campo de arquivo cru do navegador fica escondido atrás do cartão.
      results[`${phase}/${role}`].fileInput = await dialog.locator('input[type="file"]').evaluate((node) => getComputedStyle(node).position === 'absolute' ? 'hidden' : 'visible');
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'chat_retirada_janela.png') });
    }
    if (phase === 'direta') {
      // Como no site publicado: o serviço está ligado e a próxima leitura já traz a mensagem nova.
      await page.evaluate((conversationId) => {
        const real = window.Doke.services.messages;
        window.Doke.services.messages = { ...real,
          getMessagesProviderStatus: () => ({ ...real.getMessagesProviderStatus(), messagesApiActive: true }),
          listConversations: async (options) => (await real.listConversations(options)).map((item) => item.id !== conversationId ? item : { ...item,
            messages: [...item.messages, { ...item.messages[item.messages.length - 1], id: 'aaaaaaa9-1111-4111-8111-111111111119', text: 'Chego em dez minutos.', body: 'Chego em dez minutos.', createdAt: new Date().toISOString() }] }) };
        document.dispatchEvent(new CustomEvent('doke:notification-created', { detail: { source: 'realtime', notification: { type: 'message_received', conversationId } } }));
      }, CONV);
      results[`${phase}/${role}`].live = await page.locator('[data-thread-body]').getByText('Chego em dez minutos.').waitFor({ timeout: 3000 }).then(() => true, () => false);
    }
    await context.close();
  };
  try {
    const jobs = Object.keys(PHASES).flatMap((phase) => ['client', 'professional'].map((role) => [phase, role])).filter(([phase]) => !only || only === phase);
    // Quatro páginas por vez.
    await Promise.all([0, 1, 2, 3].map(async () => { while (jobs.length) await open(...jobs.shift()); }));
    if (process.env.SHOTS) console.log(JSON.stringify(results, null, 1));
    if (only) return;

    for (const [name, result] of Object.entries(results)) {
      assert.equal(result.cards.length, 1, `${name}: um cartão só`);
      assert.deepEqual(result.errors, [], `${name}: sem erro na página`);
      assert.equal(result.overflow, false, `${name}: nada passa da largura`);
    }
    const expectButtons = (name, expected) => assert.deepEqual(results[name].buttons, expected, `${name}: botões`);
    // Valor que demora: esqueleto até chegar, e tudo aparece junto.
    assert.deepEqual(results['pago/client'].seen, { half: false, skeleton: true }, 'pago/client: esqueleto em vez de meia conversa');
    expectButtons('pago/client', ['Informar um problema']);
    expectButtons('pago/professional', ['Marcar como concluído']);
    expectButtons('cobranca/client', ['Informar um problema', 'Pagar']);
    expectButtons('cobranca/professional', []);
    expectButtons('concluido/client', ['Informar um problema', 'Confirmar conclusão']);
    expectButtons('concluido/professional', []);
    expectButtons('contestado/client', ['Ver detalhes']);
    expectButtons('contestado/professional', ['Ver detalhes', 'Não aceitar', 'Aceitar']);
    assert.match(results['aceito/client'].cards[0], /O profissional aceitou.*Dinheiro devolvido|Dinheiro devolvido.*O profissional aceitou/);
    assert.doesNotMatch(results['aceito/client'].body, /Decisão da Kontrat/);
    expectButtons('respondido/professional', ['Ver detalhes']);
    assert.match(results['concluido/client'].cards[0], /Falta você aprovar/);
    assert.match(results['respondido/client'].cards[0], /Kontrat analisando.*R\$\s260,00/);
    assert.match(results['devolvido/client'].cards[0], /Dinheiro devolvido.*R\$\s260,00/);
    assert.match(results['devolvido/professional'].cards[0], /Cliente reembolsado/);
    assert.doesNotMatch(results['devolvido/client'].body, /recusado pelo profissional/, 'reembolso não é recusa');
    // "Ver detalhes" e "Ver comprovante" abrem e dizem a situação real.
    assert.match(results['respondido/client'].dialog, /Kontrat analisando.*Problema relatado/);
    assert.doesNotMatch(results['respondido/client'].dialog, /Aguardando aceite/);
    assert.match(results['devolvido/client'].dialog, /Valor devolvido ao cliente.*R\$\s260,00/);
    // Quem precisa decidir encontra o cartão no fim, mesmo depois de outra mensagem.
    assert.equal(results['concluido/client'].last, 'card');
    assert.equal(results['concluido/professional'].last, 'other');
    assert.deepEqual(results['devolvido/client'].lines.map((line) => line.replace(/, \d\d:\d\d$/, '').replace(/\s/g, ' ')), [
      'Proposta de R$ 260,00 paga', 'O profissional terminou o serviço', 'Você relatou um problema', 'O profissional respondeu', 'A Kontrat decidiu: cliente reembolsado'
    ]);
    for (const [phase, role] of [['produto', 'client'], ['produto', 'professional'], ['aluguel', 'client'], ['aluguel', 'professional'], ['direta', 'client'], ['retirada', 'client'], ['retirada', 'professional']]) await open(phase, role);
    assert.deepEqual(results['retirada/client'].buttons, ['Informar um problema', 'Recebi o item']);
    assert.deepEqual(results['retirada/client'].errors, []);
    assert.match(results['retirada/client'].window, /Recebi o item.*Foto do item \(opcional\)/);
    assert.equal(results['retirada/client'].fileInput, 'hidden', 'campo de foto com o estilo padrão');
    for (const name of ['aluguel/client', 'aluguel/professional']) {
      assert.equal(results[name].product.length, 1, `${name}: cartão do aluguel`);
      assert.match(results[name].product[0].replace(/\s+/g, ' '), /Furadeira.*Aguardando pagamento.*05\/01 a 07\/01.*R\$ 70,00.*R\$ 150,00/);
      assert.equal(results[name].serviceCard, 0, `${name}: sem cartão de serviço`);
      // Na lista, a conversa diz qual é o item e como está.
      assert.match(results[name].row, /Furadeira.*Aguardando pagamento/, `${name}: item na lista`);
    }
    assert.deepEqual(results['aluguel/client'].buttons, ['Pagar R$ 220,00', 'Mudar data', 'Cancelar aluguel']);
    const { look, calendar } = results['aluguel/client'];
    assert.equal(new Set(look.map((item) => item.size)).size, 1, 'mesmo tamanho de letra');
    assert.deepEqual(look.filter((item) => item.shadow !== 'none'), [], 'sem sombra');
    if ((Number(process.env.WIDTH) || 390) >= 1000) assert.equal(new Set(look.filter((item) => item.label !== 'Cancelar aluguel').map((item) => item.top)).size, 1, 'os principais numa fileira só no computador');
    // Cancelar fica discreto, embaixo dos outros.
    const cancel = look.find((item) => item.label === 'Cancelar aluguel');
    assert.equal(cancel.back, 'rgba(0, 0, 0, 0)', 'cancelar sem fundo');
    assert.ok(look.every((item) => item === cancel || cancel.top > item.top), 'cancelar por último');
    assert.equal(calendar, 'grid', 'calendário com estilo');
    assert.deepEqual(results['aluguel/professional'].buttons, ['Cancelar aluguel']);
    for (const name of ['produto/client', 'produto/professional']) {
      assert.equal(results[name].product.length, 1, `${name}: cartão do produto`);
      assert.match(results[name].product[0].replace(/\s+/g, ' '), /Bolo de pote.*Problema informado.*R\$ 23,00.*Chegou quebrado/);
      assert.equal(results[name].serviceCard, 0, `${name}: sem cartão de serviço`);
      assert.match(results[name].row, /Bolo de pote.*Problema informado/, `${name}: item na lista`);
    }
    assert.deepEqual(results['produto/professional'].buttons, ['Não aceitar', 'Aceitar']);
    assert.deepEqual(results['produto/client'].buttons, [], 'a equipe entra sozinha, sem botão');
    assert.deepEqual(results['direta/client'].product, [], 'sem pedido visível, sem cartão');
    assert.equal(results['direta/client'].serviceCard, 0);
    assert.equal(results['direta/client'].live, true, 'mensagem nova aparece com o aviso, sem esperar a leitura periódica');
    // A lista já nasce com o nome do item e a etiqueta, sem completar depois.
    for (const name of ['produto/client', 'aluguel/client']) assert.equal(results[name].bare, false, name + ': cartão completo desde a primeira vez');
    for (const name of ['produto/client', 'produto/professional', 'aluguel/client', 'aluguel/professional', 'direta/client']) {
      assert.equal(results[name].canWrite, true, `${name}: dá para escrever`);
      assert.equal(results[name].overflow, false, `${name}: nada passa da largura`);
      assert.deepEqual(results[name].errors, [], `${name}: sem erro na página`);
    }
    for (const [name, kind] of [['pago/client', 'orders'], ['pago/professional', 'orders'], ['produto/client', 'products'], ['produto/professional', 'products'], ['aluguel/client', 'products'], ['aluguel/professional', 'products'], ['direta/client', 'contacts']]) {
      assert.deepEqual(results[name].filters, { shown: [kind], afterFailure: true }, `${name}: filtros da lista`);
    }
    console.log('PASS um cartão por pedido em', Object.keys(results).length, 'situações');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
