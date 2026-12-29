// A janela do pedido junta a vez de quem está olhando e o que foi combinado: telas de verdade, servidor falso.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css' };
const ORDER = '11111111-1111-1111-1111-111111111111';

async function openDetail(browser, origin, { width, role, status, budget, readError = false }) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.route('**/*', (route) => (/\.(html|css)(\?|$)/.test(route.request().url()) && route.request().url().startsWith(origin)
    ? route.continue() : route.abort()));
  await page.goto(origin + '/pedidos.html');
  await page.evaluate(({ orderId, role, status, budget, readError }) => {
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
    window.Doke = {
      session: { getSession: () => ({ user }), getCurrentUser: () => user },
      services: { orders: {
        canAccept: (order) => order.status === 'pending' && role === 'professional',
        canDecline: (order) => order.status === 'pending' && role === 'professional',
        canApproveProposal: (order) => order.status === 'quoted' && role === 'client',
        canRejectProposal: (order) => order.status === 'quoted' && role === 'client',
        rejectProposal: async (id, reason, options) => { window.rejected = [id, options.budgetId]; return {}; },
        stateMachine: { canTransition: (order, next) => (order.status === 'quoted' ? next !== 'accepted' : order.status === 'pending') },
        listForCurrentUser: async () => [{ id: orderId, remoteId: orderId, title: 'Pintura da sala', status,
          clientId: role === 'client' ? 'me' : 'other', professionalId: role === 'client' ? 'other' : 'me',
          providerName: '@pintor', budgetId: 'budget-1', clientName: '@cliente', budget: 'R$ 300,00', createdAt: new Date().toISOString() }],
      } },
    };
  }, { orderId: ORDER, role, status, budget, readError });
  for (const file of ['core/order-turn.js', 'ui/system-dialog.js', 'components/chat-dialog.js', 'components/decline-reason-dialog.js', 'pages/order-visit.js', 'pages/pedidos-local-orders.js',
    'pages/pedidos/orders-data.js', 'pages/pedidos/orders-intelligence.js', 'pages/pedidos/orders-details.js']) {
    await page.addScriptTag({ path: path.join(root, 'assets/js', file) });
  }
  await page.evaluate(() => window.DokeHydrateLocalOrders({ accessGranted: true }));
  await page.locator('.order-card').waitFor({ state: 'attached', timeout: 10000 });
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
      assert.strictEqual(await turn.getByRole('button', { name: 'Pagar proposta' }).getAttribute('data-detail-chat'), '', 'pagar leva à conversa');
      assert.strictEqual(await turn.getByRole('button', { name: 'Ver detalhes' }).count(), 0);
      assert.strictEqual(await window_.getByRole('button', { name: 'Pagar proposta' }).count(), 1, 'um só botão de pagar');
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
    // Banco que não deixa ler a proposta: a tela segue com o que já tem, sem linhas vazias.
    page = await openDetail(browser, origin, { width: 390, role: 'client', status: 'quoted', budget, readError: true });
    await page.locator('[data-detail-turn]').waitFor();
    assert.ok(!(await page.locator('[data-orders-detail-page]').innerText()).includes('O que foi combinado'));
    await page.close();
    console.log('order single screen: ok');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections?.();
  }
})().catch((error) => { console.error(error); process.exit(1); });
