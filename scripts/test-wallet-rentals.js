// Carteira: o quadro de aluguéis soma o que o dono tem a receber e o que já recebeu. Só leitura.
const assert = require('assert');
const path = require('path');
const { chromium } = require('playwright');

const rows = [
  // Pago e em andamento: a receber.
  { owner_id: 'dono', status: 'accepted', paid_at: 'x', rent_cents: 7000, deposit_returned_at: null },
  // Encerrado: as diárias entram, mais o que ficou da caução.
  { owner_id: 'dono', status: 'accepted', paid_at: 'x', rent_cents: 3500, deposit_returned_at: 'x', deposit_to_owner_cents: 5000, rent_refund_cents: 0 },
  // Cancelado com o dinheiro devolvido: nada.
  { owner_id: 'dono', status: 'cancelled', paid_at: 'x', rent_cents: 9000, deposit_returned_at: 'x', deposit_to_owner_cents: 0, rent_refund_cents: 9000 },
  // Aceito sem pagar e aluguel de outra pessoa: nada.
  { owner_id: 'dono', status: 'accepted', paid_at: null, rent_cents: 1000, deposit_returned_at: null },
  { owner_id: 'outro', status: 'accepted', paid_at: 'x', rent_cents: 1000, deposit_returned_at: null }
];

(async () => {
  const browser = await chromium.launch();
  try {
    const run = async (data, error = null) => {
      const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
      await page.setContent('<section data-wallet-rentals hidden><strong data-rentals-pending></strong><strong data-rentals-received></strong></section>');
      await page.addScriptTag({ path: path.join(__dirname, '..', 'assets/js/components/wallet-rentals.js') });
      await page.evaluate(async ({ data, error }) => {
        const api = { auth: { getSession: async () => ({ data: { session: { user: { id: 'dono' } } } }) },
          from: () => { const tests = []; const q = { select: () => q, limit: () => q,
            eq: (k, v) => { tests.push((r) => r[k] === v); return q; }, not: (k) => { tests.push((r) => r[k] !== null); return q; },
            then: (done) => done(error ? { data: null, error } : { data: data.filter((r) => tests.every((t) => t(r))), error: null }) }; return q; } };
        await window.KontratWalletRentals.render(document.querySelector('[data-wallet-rentals]'), api);
      }, { data, error });
      const seen = await page.evaluate(() => ({ hidden: document.querySelector('[data-wallet-rentals]').hidden,
        pending: document.querySelector('[data-rentals-pending]').textContent.replace(/\s/g, ' '),
        received: document.querySelector('[data-rentals-received]').textContent.replace(/\s/g, ' ') }));
      await page.close();
      return seen;
    };
    assert.deepStrictEqual(await run(rows), { hidden: false, pending: 'R$ 70,00', received: 'R$ 85,00' });
    // Quem nunca alugou nada não vê o quadro; erro de leitura também não mostra zeros falsos.
    assert.strictEqual((await run([])).hidden, true);
    assert.strictEqual((await run(rows, { message: 'fora do ar' })).hidden, true);
    console.log('Wallet rentals: PASS');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
