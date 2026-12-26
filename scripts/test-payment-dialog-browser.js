'use strict';
// O modal de pagamento num navegador de verdade: sucesso, erro, sem permissão e já pago.
const assert = require('node:assert/strict');
const fs = require('fs');
const { chromium } = require('@playwright/test');

const source = fs.readFileSync('assets/js/components/payment/test-payment-dialog.js', 'utf8');

async function scene(browser, stubs) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.setContent('<!doctype html><body></body>');
  await page.addScriptTag({ content: source });
  await page.evaluate((config) => {
    window.calls = [];
    window.paidCount = 0;
    window.Doke = {
      services: { orders: { getById: async () => ({ status: config.status || 'quoted', amountCents: 28000, budgetId: 'b1', proposalDecision: { budgetId: 'b1' } }) } },
      financeRepository: {
        loadPayments: async () => config.payments || [],
        loadCharges: async () => [],
        payQuoteSandbox: async (orderId, cents, method) => {
          window.calls.push([orderId, cents, method]);
          if (config.error) throw new Error(config.error);
        }
      }
    };
    return window.DokeTestPayment.open({ kind: 'quote', orderId: 'o1', provider: 'Ana', service: 'Limpeza', onPaid: () => { window.paidCount += 1; } });
  }, stubs);
  const status = () => page.locator('[data-payment-dialog-status]').innerText();
  const action = page.locator('[data-payment-dialog-action]');
  return { page, status, action };
}

(async () => {
  const browser = await chromium.launch();
  try {
    let { page, status, action } = await scene(browser, {});
    assert.equal(await page.locator('[data-payment-dialog-points] input').isDisabled(), true);
    await page.getByText('Crédito').click();
    await action.click();
    assert.deepEqual(await page.evaluate(() => window.calls), [['o1', 28000, 'credit_card']]);
    assert.equal(await status(), 'Pagamento confirmado.');
    assert.equal(await page.evaluate(() => window.paidCount), 1);
    assert.equal(await page.locator('[data-payment-dialog-done-title]').innerText(), 'Pagamento confirmado');
    assert.equal(await page.locator('[data-payment-dialog-done-detail]').innerText(), 'Para Ana · Crédito de teste');
    await action.click();
    assert.equal(await page.locator('[data-test-payment-dialog]').count(), 0, 'fecha depois de pago');

    ({ page, status, action } = await scene(browser, { error: 'DOKE_FINANCE_SANDBOX_OPERATION_FAILED' }));
    await action.click();
    assert.equal(await status(), 'Não foi possível concluir. Tente de novo.');
    assert.equal(await action.isEnabled(), true);
    assert.equal(await page.evaluate(() => window.paidCount), 0);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-test-payment-dialog]').count(), 0, 'Escape fecha');

    ({ page, status, action } = await scene(browser, { error: 'DOKE_FINANCE_SANDBOX_CLIENT_REQUIRED' }));
    await action.click();
    assert.equal(await status(), 'Só o cliente deste pedido pode pagar.');

    ({ page, status, action } = await scene(browser, { payments: [{ orderId: 'o1', syncStatus: 'synced', status: 'held' }], status: 'in_progress' }));
    assert.equal(await status(), 'Este pagamento já foi feito.');
    assert.equal(await page.locator('[data-payment-dialog-done-title]').innerText(), 'Pagamento já feito');
    assert.deepEqual(await page.evaluate(() => window.calls), []);
    console.log('PASS payment dialog');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
