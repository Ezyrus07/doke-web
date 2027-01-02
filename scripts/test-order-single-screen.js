// A janela do pedido junta a vez de quem está olhando e o que foi combinado: telas de verdade, servidor falso.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css' };
const ORDER = '11111111-1111-1111-1111-111111111111';

async function openDetail(browser, origin, { width, role, status, budget, readError = false, chats = null }) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.route('**/*', (route) => (/\.(html|css)(\?|$)/.test(route.request().url()) && route.request().url().startsWith(origin)
    ? route.continue() : route.abort()));
  await page.goto(origin + '/pedidos.html');
  await page.evaluate(({ orderId, role, status, budget, readError, chats }) => {
    document.querySelectorAll('[data-doke-document-preloader],[class*="skeleton"]').forEach((node) => node.remove());
    document.documentElement.removeAttribute('data-auth-guard');
    document.documentElement.classList.remove('doke-mobile-shell-pending');
    document.documentElement.style.visibility = document.body.style.visibility = 'visible';
    const rows = { budgets: budget ? [budget] : [] };
    const from = (table) => {
      const query = { select: () => query, eq: () => query, order: () => query, limit: () => query,
        then: (ok, fail) => (readError ? Promise.reject(new Error('sem acesso')) : Promise.resolve({ data: rows[table] || [] })).then(ok, fail) };
      return query;
    };
    window.DokeSupabase = { getClient: () => ({ from, rpc: async () => ({ data: null }) }) };
    const user = { id: 'me', role, name: 'Ana' };
    window.paid = [];
    window.sent = [];
    window.chats = chats === 'none' ? [] : chats || [{ id: 'conv-1', orderId, messages: [
      { id: 'm1', senderId: 'other', body: 'primeira, fora do resumo', createdAt: '2026-12-01T10:00:00Z' },
      { id: 'm2', senderId: 'me', body: 'Pode ser sábado?', createdAt: '2026-12-01T10:01:00Z' },
      { id: 'm3', senderId: 'other', body: 'apagada', status: 'removed', createdAt: '2026-12-01T10:02:00Z' },
      { id: 'm4', senderId: 'other', body: '<img src=x onerror="window.hacked=1">Sábado às 9h', createdAt: '2026-12-01T10:03:00Z' },
    ] }];
    window.Doke = {
      financeRepository: {
        // Proposta de R$ 300 mais uma cobrança extra de R$ 50: é a soma guardada que se libera.
        loadPayments: async () => (status === 'in_progress' ? [300, 50].map((chargedAmount) => ({ orderId, chargedAmount, status: 'held', syncStatus: 'synced' })) : []),
        payQuoteSandbox: async (...args) => { window.paid.push(args); return {}; },
        loadOrderCompletionState: async () => ({ completions: status === 'in_progress' ? [{ status: 'requested' }] : [], openCharges: [], paid: status === 'in_progress' ? [{}] : [] }),
        uploadOrderEvidence: async () => 'foto',
        approveOrderCompletion: async (...args) => { window.released = args; return {}; },
      },
      messageCommandReliability: { createCommandId: () => 'cmd-' + (window.ids = (window.ids || 0) + 1) },
      session: { getSession: () => ({ user }), getCurrentUser: () => user },
      services: { messages: {
        listConversations: async (filters) => { window.asked = filters; return window.chats; },
        sendMessage: async (id, payload) => {
          window.sent.push([id, payload.body, payload.clientMutationId]);
          if (window.sendError) throw new Error('sem rede');
          window.chats[0].messages.push({ id: 'n' + window.sent.length, senderId: 'me', body: payload.body, createdAt: new Date().toISOString() });
          return {};
        },
      }, orders: {
        canAccept: (order) => order.status === 'pending' && role === 'professional',
        canDecline: (order) => order.status === 'pending' && role === 'professional',
        canApproveProposal: (order) => order.status === 'quoted' && role === 'client',
        canRejectProposal: (order) => order.status === 'quoted' && role === 'client',
        canApproveProposalVersion: () => true,
        approveProposal: async (id, options) => {
          if (window.approveError) throw new Error(window.approveError);
          window.approved = options.budgetId;
          return { decision: { budgetId: options.budgetId } };
        },
        getById: async () => ({ status, amountCents: 30000, budgetId: 'budget-1', proposalDecision: window.approved ? { budgetId: window.approved } : null }),
        rejectProposal: async (id, reason, options) => { window.rejected = [id, options.budgetId]; return {}; },
        stateMachine: { canTransition: (order, next) => (order.status === 'quoted' ? next !== 'accepted' : order.status === 'pending') },
        listForCurrentUser: async () => [{ id: orderId, remoteId: orderId, title: 'Pintura da sala', status,
          clientId: role === 'client' ? 'me' : 'other', professionalId: role === 'client' ? 'other' : 'me',
          providerName: '@pintor', budgetId: 'budget-1', clientName: '@cliente', budget: 'R$ 300,00', createdAt: new Date().toISOString() }],
      } },
    };
  }, { orderId: ORDER, role, status, budget, readError, chats });
  for (const file of ['core/order-turn.js', 'ui/system-dialog.js', 'components/chat-dialog.js', 'components/device-share.js', 'components/decline-reason-dialog.js', 'components/payment/test-payment-dialog.js', 'pages/order-visit.js', 'pages/pedidos-local-orders.js',
    'pages/pedidos/orders-data.js', 'pages/pedidos/orders-intelligence.js', 'pages/pedidos/orders-detail-talk.js', 'pages/pedidos/orders-details.js']) {
    await page.addScriptTag({ path: path.join(root, 'assets/js', file) });
  }
  // Na página de Pedidos a janela tem endereço próprio; o Esc é dela ou da janela que estiver por cima.
  await page.evaluate(() => { window.DokeOrders.detailRoute = { isActive: () => true, open() {}, back: async () => {} }; });
  await page.evaluate(() => window.DokeHydrateLocalOrders({ accessGranted: true }));
  await page.locator('.order-card').waitFor({ state: 'attached', timeout: 10000 });
  // A conclusão pedida chega depois, e a lista é desenhada de novo.
  if (status === 'in_progress') await page.locator('.order-card__actions button').filter({ hasText: 'Confirmar conclusão' }).waitFor({ state: 'attached' });
  await page.evaluate(() => window.DokeOrders.details.presentPage(document.querySelector('.order-card')));
  return page;
}

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const budget = { amount_cents: 30000, status: 'sent', declined_at: null,
    details: { included: 'Duas demãos, teto e paredes', material: 'incluso', days: 2, excluded: 'Massa corrida' } };
  try {
    for (const width of [390, 820, 1280]) {
      const page = await openDetail(browser, origin, { width, role: 'client', status: 'quoted', budget });
      const window_ = page.locator('[data-orders-detail-page]');
      const turn = window_.locator('[data-detail-turn]');
      await turn.waitFor();
      assert.strictEqual(await window_.locator('[data-detail-actions] [data-detail-chat]').evaluate((node) => node.classList.contains('doke-btn--primary')), false, 'um só botão forte');
      assert.ok(await turn.evaluate((node) => node.getBoundingClientRect().top - node.previousElementSibling.getBoundingClientRect().bottom) >= 8, 'bloco separado do resumo');
      assert.match(await turn.innerText(), /Sua vez/);
      assert.strictEqual(await turn.getByRole('button', { name: 'Ver detalhes' }).count(), 0);
      assert.strictEqual(await window_.getByRole('button', { name: /^Pagar/ }).count(), 1, 'um só botão de pagar');
      await window_.getByText('Duas demãos, teto e paredes').waitFor();
      for (const text of ['Inclui', 'Não inclui', 'Massa corrida', 'Incluso', '2 dias']) assert.ok((await window_.innerText()).includes(text), text);
      assert.strictEqual(await page.evaluate(() => document.querySelector('[data-orders-detail-page] .doke-system-dialog__body').scrollWidth
        <= document.querySelector('[data-orders-detail-page] .doke-system-dialog__body').clientWidth + 1), true, 'sem rolagem de lado');
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `pedido-real-${width}.png`) });
      // Recusar pede o motivo, e a avaliação/conclusão pedem confirmação: as duas janelas ficam por cima.
      const onTop = (selector) => page.locator(selector).evaluate((node) => {
        const box = node.querySelector('section button').getBoundingClientRect();
        return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      });
      await turn.getByRole('button', { name: 'Recusar' }).click();
      await page.locator('[data-doke-system-dialog]:not([hidden])').waitFor();
      assert.strictEqual(await onTop('[data-doke-system-dialog]'), true, 'motivo por cima');
      await page.getByRole('button', { name: 'Mudei de ideia' }).click();
      await page.locator('[data-doke-dialog-confirm]').click();
      await page.waitForFunction(() => window.rejected);
      assert.deepStrictEqual(await page.evaluate(() => window.rejected), [await page.evaluate(() => document.querySelector('.order-card').dataset.remoteOrderId), 'budget-1'], 'recusa leva o número da proposta');
      await page.evaluate(() => { window.DokeChatDialog.confirm({ title: 'Marcar como concluído', text: 'Teste', confirmText: 'Marcar' }); });
      await page.locator('[data-doke-chat-dialog]').waitFor();
      assert.strictEqual(await onTop('[data-doke-chat-dialog]'), true, 'confirmação por cima');
      await page.keyboard.press('Escape');
      await page.locator('[data-doke-chat-dialog]').waitFor({ state: 'detached' });
      assert.strictEqual(await window_.evaluate((node) => node.open), true, 'o pedido continua aberto');
      await page.close();
    }
    // Profissional com pedido novo decide ali mesmo; pedido encerrado não mostra o bloco nem linhas vazias.
    let page = await openDetail(browser, origin, { width: 390, role: 'professional', status: 'pending', budget: null });
    await page.locator('[data-detail-turn]').getByRole('button', { name: 'Aceitar pedido' }).waitFor();
    assert.ok(!(await page.locator('[data-orders-detail-page]').innerText()).includes('Não inclui'));
    await page.close();
    page = await openDetail(browser, origin, { width: 390, role: 'client', status: 'cancelled', budget: null });
    assert.strictEqual(await page.locator('[data-detail-turn]').isHidden(), true, 'pedido encerrado não mostra o bloco');
    await page.close();
    // Serviço concluído: quem contratou leva um lembrete para o próprio calendário, só se quiser.
    page = await openDetail(browser, origin, { width: 390, role: 'client', status: 'completed', budget });
    const remind = page.locator('[data-detail-turn]').getByRole('button', { name: 'Lembrar de refazer' });
    await remind.click();
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'lembrar-390.png') });
    let files = 0;
    page.on('download', () => { files += 1; });
    await page.keyboard.press('Escape');
    await page.locator('[data-doke-chat-dialog]').waitFor({ state: 'detached' });
    await remind.click();
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Daqui a 6 meses' }).click()]);
    const ics = fs.readFileSync(await file.path(), 'utf8');
    const day = await page.evaluate(() => window.KontratDeviceShare.monthsAhead(6));
    assert.ok(ics.includes('SUMMARY:Refazer: Pintura da sala') && ics.includes('DTSTART;VALUE=DATE:' + day.replaceAll('-', '')), ics);
    assert.ok(ics.includes('perfil.html?id=other') && ics.includes('BEGIN:VALARM') && ics.includes('UID:refazer-' + ORDER));
    assert.strictEqual(files, 1, 'fechar não baixa nada');
    await page.close();
    page = await openDetail(browser, origin, { width: 390, role: 'professional', status: 'completed', budget });
    assert.strictEqual(await page.getByRole('button', { name: 'Lembrar de refazer' }).count(), 0);
    await page.close();
    // Banco que não deixa ler a proposta: a tela segue com o que já tem, sem linhas vazias.
    page = await openDetail(browser, origin, { width: 390, role: 'client', status: 'quoted', budget, readError: true });
    await page.locator('[data-detail-turn]').waitFor();
    assert.ok(!(await page.locator('[data-orders-detail-page]').innerText()).includes('O que foi combinado'));
    await page.close();
    // Abrir o pagamento e desistir não aprova nem cobra nada.
    page = await openDetail(browser, origin, { width: 390, role: 'client', status: 'quoted', budget });
    await page.locator('[data-detail-turn]').getByRole('button', { name: /^Pagar R/ }).click();
    await page.locator('[data-test-payment-dialog]').getByRole('button', { name: 'Confirmar pagamento' }).waitFor();
    await page.keyboard.press('Escape');
    assert.deepStrictEqual(await page.evaluate(() => [window.approved || null, window.paid.length]), [null, 0]);
    await page.close();
    // Pagar sem sair do pedido: o toque em confirmar aprova a versão mostrada e paga.
    for (const width of [390, 1280]) {
      page = await openDetail(browser, origin, { width, role: 'client', status: 'quoted', budget });
      const pay = page.locator('[data-detail-turn]').getByRole('button', { name: /^Pagar R/ });
      await pay.click();
      const payment = page.locator('[data-test-payment-dialog]');
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `pagar-${width}.png`) });
      await payment.getByRole('button', { name: 'Confirmar pagamento' }).click();
      await payment.getByText('Pagamento confirmado').first().waitFor();
      assert.strictEqual(await page.evaluate(() => window.approved), 'budget-1');
      assert.deepStrictEqual(await page.evaluate(() => window.paid[0].slice(1)), [30000, 'pix', 'budget-1']);
      await page.close();
    }
    // Versão que mudou: avisa e não abre pagamento.
    page = await openDetail(browser, origin, { width: 390, role: 'client', status: 'quoted', budget });
    await page.evaluate(() => { window.approveError = 'DOKE_PROPOSAL_CHANGED'; });
    await page.locator('[data-detail-turn]').getByRole('button', { name: /^Pagar R/ }).click();
    await page.getByRole('button', { name: 'Confirmar pagamento' }).click();
    await page.getByText('A proposta mudou').waitFor();
    assert.strictEqual(await page.evaluate(() => window.paid.length), 0);
    await page.close();
    // Confirmar o serviço e liberar o dinheiro, sem ir para a conversa. Fechar não libera nada.
    page = await openDetail(browser, origin, { width: 390, role: 'client', status: 'in_progress', budget });
    const release = page.locator('[data-detail-turn]').getByRole('button', { name: 'Confirmar conclusão' });
    await release.click();
    const confirm = page.locator('[data-doke-chat-dialog]');
    await confirm.getByText(/350,00 vai para o profissional/).waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'liberar-390.png') });
    await page.keyboard.press('Escape');
    assert.strictEqual(await page.evaluate(() => window.released || null), null);
    await release.click();
    await confirm.getByRole('button', { name: 'Aprovar' }).click();
    await page.waitForFunction(() => window.released);
    assert.strictEqual(await page.evaluate(() => window.released[1]), 35000);
    await page.close();
    // O profissional não vê pagar nem confirmar.
    page = await openDetail(browser, origin, { width: 390, role: 'professional', status: 'quoted', budget });
    assert.strictEqual(await page.getByRole('button', { name: /^Pagar R|Confirmar conclusão/ }).count(), 0);
    await page.close();
    // A conversa dentro do pedido: as três últimas, envio, falha e quem não tem conversa.
    for (const width of [390, 1280]) {
      page = await openDetail(browser, origin, { width, role: 'client', status: 'quoted', budget });
      const talk = page.locator('[data-detail-talk]');
      await talk.getByText('Sábado às 9h').waitFor();
      const text = await talk.innerText();
      assert.ok(text.includes('Pode ser sábado?') && text.includes('Mensagem apagada') && !text.includes('fora do resumo'));
      assert.strictEqual(await page.evaluate(() => window.hacked || null), null, 'texto não vira código');
      // Os balões são como os de Mensagens: hora em cima, sem nome à vista, azul claro no meu e quase branco no outro.
      const bubbles = await talk.locator('li').evaluateAll((items) => items.map((item) => {
        const look = getComputedStyle(item);
        const author = item.querySelector('strong').getBoundingClientRect();
        return [look.backgroundColor, look.borderTopLeftRadius, author.width <= 1, item.querySelector('time').textContent];
      }));
      assert.deepStrictEqual(bubbles.map((bubble) => bubble.slice(0, 3)), [
        ['rgb(228, 240, 253)', '20px', true], ['rgb(247, 250, 252)', '20px', true], ['rgb(247, 250, 252)', '20px', true]]);
      assert.ok(bubbles.every((bubble) => /^\d{2}:\d{2}$/.test(bubble[3])), 'hora em cada balão');
      assert.deepStrictEqual(await page.evaluate(() => window.asked), { orderId: ORDER });
      const field = talk.getByRole('textbox', { name: 'Escrever mensagem' });
      await page.evaluate(() => { window.sendError = true; });
      await field.fill('Fechado');
      await field.press('Enter');
      await talk.getByText('Não foi possível enviar').waitFor();
      assert.strictEqual(await field.inputValue(), 'Fechado', 'o texto não se perde');
      await page.evaluate(() => { window.sendError = false; });
      await talk.getByRole('button', { name: 'Enviar' }).click();
      await page.waitForFunction(() => document.querySelector('[data-detail-talk] input').value === '');
      await talk.getByText('Fechado').waitFor();
      assert.strictEqual(await talk.locator('li.is-mine').last().evaluate((item) => getComputedStyle(item).backgroundColor), 'rgb(228, 240, 253)');
      const sent = await page.evaluate(() => window.sent);
      assert.strictEqual(sent[0][2], sent[1][2], 'tentar de novo não duplica');
      assert.strictEqual(await page.getByRole('button', { name: 'Ver a conversa inteira' }).count(), 1);
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `conversa-${width}.png`) });
      if (width === 1280) {
        const [left, right] = await Promise.all(['[data-detail-turn]', '[data-detail-talk]'].map((selector) => page.locator(selector).boundingBox()));
        assert.ok(right.x > left.x + left.width - 1, 'no computador a conversa fica ao lado');
      }
      await page.close();
    }
    for (const [status, chats, label] of [
      ['quoted', 'none', 'sem conversa'],
      ['pending', null, 'pedido ainda não aceito'],
      ['quoted', [{ id: 'x', orderId: 'outro-pedido', messages: [{ id: '1', body: 'de outro pedido' }] }], 'conversa de outro pedido'],
    ]) {
      page = await openDetail(browser, origin, { width: 390, role: 'client', status, budget, chats });
      await page.waitForTimeout(150);
      assert.strictEqual(await page.locator('[data-detail-talk]').isHidden(), true, label);
      assert.strictEqual(await page.getByRole('button', { name: 'Abrir conversa' }).count(), 1, label);
      await page.close();
    }
    console.log('order single screen: ok');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections?.();
  }
})().catch((error) => { console.error(error); process.exit(1); });
