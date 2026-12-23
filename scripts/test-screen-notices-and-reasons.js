'use strict';
// Avisos na tela (fechar, arrastar, suporte, conversa aberta) e janela com motivos prontos no celular.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const file = (name) => path.join(root, name);

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true });
    await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="pt-BR"><body><button id="antes">Abrir</button></body></html>' }));
    await page.goto('http://kontrat.test/');
    await page.evaluate(() => {
      window.Doke = {
        accountStorage: {}, session: { getCurrentUser: () => ({ id: 'eu', role: 'client' }) },
        notificationDelivery: { outcomes: { ALLOW_TOAST: 'ALLOW' }, decide: () => ({ outcome: 'ALLOW' }), flushDigest: () => ({}) }
      };
      window.DokeNavigate = (url) => { window.destino = url; };
    });
    for (const css of ['assets/css/components/overlays/system-dialog.css', 'assets/css/components/feedback/notification-event-toast.css']) await page.addStyleTag({ path: file(css) });
    for (const js of ['assets/js/components/operational-event-toast.js', 'assets/js/ui/system-dialog.js', 'assets/js/components/decline-reason-dialog.js']) await page.addScriptTag({ path: file(js) });

    const toasts = page.locator('[data-operational-event-toast]:not(.is-leaving)');
    const notify = (notification) => page.evaluate((detail) => document.dispatchEvent(new CustomEvent('doke:notification-created', { detail: { notification: detail } })), notification);

    await notify({ id: 'n1', userId: 'eu', type: 'support_reply', category: 'system', title: 'O suporte respondeu', body: 'Seu chamado tem uma resposta.', targetUrl: 'ajuda.html?chamado=1', actionLabel: 'Ver chamado' });
    assert.equal(await toasts.count(), 1);
    assert.match(await toasts.first().getAttribute('class'), /doke-event-toast--support/);
    // No celular, um aviso por vez e o suporte na frente; o outro espera a vez.
    const visible = page.locator('[data-operational-event-toast]:not(.is-leaving):not([hidden])');
    await notify({ id: 'n1b', userId: 'eu', type: 'order_paid', title: 'Pagamento', body: 'x', orderId: 'p9' });
    assert.equal(await visible.count(), 1);
    assert.match(await visible.innerText(), /O suporte respondeu/);
    await page.waitForTimeout(6800);
    assert.equal(await toasts.count(), 2, 'quem espera não some antes de ser visto');
    await visible.getByRole('button', { name: 'Fechar aviso' }).click();
    await page.waitForTimeout(300);
    assert.match(await visible.innerText(), /Pagamento/, 'o próximo aparece');
    await visible.getByRole('button', { name: 'Fechar aviso' }).click();
    await notify({ id: 'n1c', userId: 'eu', type: 'support_reply', category: 'system', title: 'O suporte respondeu', body: 'x', targetUrl: 'ajuda.html?chamado=2' });
    await page.waitForTimeout(6800);
    assert.equal(await toasts.count(), 1, 'a resposta do suporte não some sozinha');
    await page.getByRole('button', { name: 'Fechar aviso' }).click();
    assert.equal(await toasts.count(), 0, 'fecha no X');
    assert.equal(await page.evaluate(() => window.destino), undefined, 'fechar não abre o aviso');

    await notify({ id: 'n2', userId: 'eu', type: 'order_update', title: 'Pedido aceito', body: 'Abra a conversa.', orderId: 'p1' });
    const box = await toasts.first().boundingBox();
    await toasts.first().evaluate((node, y) => {
      const fire = (type, clientY) => node.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', clientX: 100, clientY }));
      fire('pointerdown', y); fire('pointermove', y - 60); fire('pointerup', y - 60);
    }, box.y + 20);
    assert.equal(await toasts.count(), 0, 'arrastar para cima fecha');

    await notify({ id: 'n2b', userId: 'eu', type: 'order_update', title: 'Pedido aceito', body: 'Repetido.', orderId: 'p1' });
    assert.equal(await toasts.count(), 0, 'o mesmo fato por dois caminhos avisa uma vez');
    await page.waitForTimeout(8100);
    await notify({ id: 'n3', userId: 'eu', type: 'order_update', title: 'Proposta', body: 'Abra.', orderId: 'p1' });
    await toasts.first().locator('.doke-event-toast__main').click();
    assert.match(await page.evaluate(() => window.destino), /order=p1/);

    await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<div data-open-conversation="c1" data-open-order="p1">conversa</div>'); });
    await notify({ id: 'n4', userId: 'eu', type: 'order_done', title: 'Pago', body: 'x', orderId: 'p1' });
    assert.equal(await toasts.count(), 0, 'nada por cima da conversa aberta');
    await notify({ id: 'n5', userId: 'eu', type: 'order_paid', title: 'Pago', body: 'x', orderId: 'p2' });
    assert.equal(await toasts.count(), 1, 'outro pedido continua avisando');
    await notify({ id: 'n6', userId: 'outra', type: 'order_paid', title: 'Alheio', body: 'x', orderId: 'p3' });
    assert.equal(await toasts.count(), 1, 'aviso de outra conta não aparece');

    // O aviso ao vivo (outra aba) usa o mesmo lugar e não repete o que já foi avisado.
    await page.evaluate(() => document.querySelector('.doke-event-toast-region').replaceChildren());
    await page.addStyleTag({ path: file('assets/css/components/in-app-notifications.css') });
    for (const js of ['assets/js/core/notification-toast.js', 'assets/js/features/in-app-notifications.js']) await page.addScriptTag({ path: file(js) });
    const live = await page.evaluate(() => {
      const delivery = window.Doke.notificationDelivery;
      delivery.decide = () => ({ outcome: 'ALLOW_TOAST' });
      window.Doke.notificationToast.configure({ onPlaySound() {}, getAccountKey: () => 'eu' });
      const send = (detail) => window.DokeInAppNotifications.show(detail);
      return [
        send({ id: 'v1', userId: 'eu', type: 'order_live', title: 'Aberta', orderId: 'p1' }),
        send({ id: 'n5', userId: 'eu', type: 'order_paid', title: 'Repetido', orderId: 'p2' }),
        send({ id: 'v2', userId: 'eu', type: 'community_event', title: 'Evento novo', body: 'Sexta' })
      ];
    });
    assert.deepEqual(live, [false, false, true]);
    assert.equal(await page.locator('.doke-event-toast-region .doke-live-toast:visible').count(), 1);
    await page.getByRole('button', { name: 'Fechar notificação' }).click();

    const ask = () => page.evaluate(() => { window.resposta = window.DokeDeclineReasonDialog.request({ kind: 'reject' }); });
    const confirm = page.locator('[data-doke-dialog-confirm]');
    const surface = page.locator('.doke-system-dialog__surface');
    await ask();
    assert.equal(await confirm.isDisabled(), true, 'sem motivo não recusa');
    assert.equal(await page.locator('[data-doke-dialog-input]').isVisible(), false);
    const place = await surface.boundingBox();
    assert.ok(Math.abs((place.y + place.height / 2) - 406) < 3, 'janela no meio da tela');
    await page.getByRole('button', { name: 'O valor está alto' }).click();
    await confirm.click();
    assert.equal(await page.evaluate(() => window.resposta), 'O valor está alto');

    await ask();
    assert.equal(await confirm.isDisabled(), true, 'a escolha anterior não fica marcada');
    await page.getByRole('button', { name: 'Outro motivo' }).click();
    assert.equal(await confirm.isDisabled(), true, 'outro motivo pede texto');
    await page.locator('[data-doke-dialog-input]').fill('Vou esperar um mês');
    await confirm.click();
    assert.equal(await page.evaluate(() => window.resposta), 'Vou esperar um mês');

    await ask();
    await page.getByRole('button', { name: 'Voltar' }).click();
    assert.equal(await page.evaluate(() => window.resposta), null);

    await page.evaluate(() => { window.resposta = window.DokeDialog.prompt('Nome?', 'Ana', {}); });
    assert.equal(await page.locator('[data-doke-dialog-options]').isVisible(), false);
    await confirm.click();
    assert.equal(await page.evaluate(() => window.resposta), 'Ana', 'pergunta comum continua igual');
    console.log('PASS screen notices and ready-made reasons');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
