'use strict';
// Aviso criado com a pessoa fora pula na tela quando ela entra, uma vez só.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const file = (name) => path.join(__dirname, '..', name);

(async () => {
  // Aviso que o banco cria sem chave própria continua podendo pular na tela.
  const contract = { window: {} };
  require('node:vm').runInNewContext(require('node:fs').readFileSync(file('assets/js/core/notification-event.js'), 'utf8'), contract);
  const events = contract.window.Doke.notificationEvent;
  // Todo aviso que o banco cria precisa ser aceito; o que o filtro não conhece some sem aparecer.
  for (const type of ['product_order', 'product_question', 'community_report', 'rental_request', 'rental_decision',
    'review_reminder', 'certificate_review', 'service_review_approved', 'support_reply']) {
    assert.equal(events.normalize({ type, category: 'system', remoteId: 'r1' }).accepted, true, type);
  }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="pt-BR"><body></body></html>' }));
    const open = async () => {
      await page.goto('http://kontrat.test/');
      await page.evaluate(() => {
        window.Doke = {
          accountStorage: {}, session: { getCurrentUser: () => ({ id: 'eu', role: 'professional' }) },
          notificationDelivery: { outcomes: { ALLOW_TOAST: 'ALLOW' }, decide: (item) => ({ outcome: item.type === 'mudo' ? 'NO' : 'ALLOW' }), flushDigest: () => ({}) }
        };
        window.DokeNavigate = (url) => { window.destino = url; };
      });
      await page.addScriptTag({ path: file('assets/js/components/operational-event-toast.js') });
    };
    const sync = (items, extra = {}) => page.evaluate(([items, extra]) => document.dispatchEvent(new CustomEvent('doke:notifications-synced', {
      detail: { source: 'remote-list', accountId: 'eu', items, ...extra }
    })), [items, extra]);
    const item = (id, more = {}) => ({ id, userId: 'eu', type: 'product_review', category: 'system', title: 'Produto aprovado',
      body: '"Mop" já aparece na loja.', targetUrl: 'perfil-profissional.html', createdAt: new Date().toISOString(), ...more });
    const toasts = page.locator('[data-operational-event-toast]:not(.is-leaving)');

    await open();
    await sync([item('lido', { read: true }), item('velho', { createdAt: '2020-01-01T00:00:00Z' }), item('alheio', { userId: 'outra' }), item('mudo', { type: 'mudo' })]);
    await sync([item('n1')], { accountId: 'outra' });
    await sync([item('n1')], { source: 'local-list' });
    assert.equal(await toasts.count(), 0, 'só aviso novo, desta conta, confirmado pelo banco e permitido');
    await sync([item('n1')]);
    await toasts.first().waitFor();
    assert.match(await toasts.first().innerText(), /Produto aprovado[\s\S]*já aparece na loja/);
    await toasts.first().locator('.doke-event-toast__main').click();
    assert.equal(await page.evaluate(() => window.destino), 'perfil-profissional.html');

    await open();
    await sync([item('n1')]);
    await page.waitForTimeout(200);
    assert.equal(await toasts.count(), 0, 'não repete na próxima página');
    await sync([item('n2'), item('n3', { createdAt: new Date(Date.now() - 60000).toISOString() })]);
    await toasts.first().waitFor();
    assert.equal(await toasts.count(), 1, 'vários viram um só');
    assert.match(await toasts.first().innerText(), /avisos novos[\s\S]*mais 1 aviso/);
    // Pedido novo espera a pessoa: fica até abrir ou fechar. Os outros somem sozinhos.
    await open();
    await page.evaluate(() => { for (const [id, type] of [['p1', 'order_requested'], ['p2', 'product_review']]) document.dispatchEvent(new CustomEvent('doke:notifications-synced', { detail: { source: 'remote-list', accountId: 'eu', items: [{ id, userId: 'eu', type, category: 'orders', title: id, body: 'x', targetUrl: 'pedidos.html', createdAt: new Date().toISOString() }] } })); });
    await page.waitForTimeout(7500);
    assert.deepEqual(await toasts.locator('strong').allInnerTexts(), ['p1'], 'só o pedido novo continua na tela');
    console.log('Missed notices: PASS');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
