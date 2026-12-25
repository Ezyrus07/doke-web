// Aviso "pedidos esperando você" no Início, com um banco falso.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<div hidden><a data-home-turn href="pedidos.html?filtro=action"></a></div>');
    await page.evaluate(() => {
      const orders = [
        { id: 'a', status: 'quoted', client_id: 'me', professional_id: 'p', metadata: {} },
        { id: 'b', status: 'requested', client_id: 'me', professional_id: 'p', metadata: {} },
        { id: 'c', status: 'in_progress', client_id: 'me', professional_id: 'p', metadata: {} },
        { id: 'd', status: 'accepted', client_id: 'x', professional_id: 'me', metadata: {} }
      ];
      window.fake = { role: 'client', completions: [{ order_id: 'c' }], error: null, logged: true };
      const table = (name) => {
        const rows = () => (name === 'orders' ? orders : name === 'order_completions' ? window.fake.completions : []);
        const query = { select: () => query, or: () => query, eq: () => query, in: () => query, is: () => query, neq: () => query, gt: () => query,
          then: (ok, fail) => Promise.resolve({ data: rows(), error: window.fake.error }).then(ok, fail) };
        return query;
      };
      window.DokeSupabase = { getClient: () => ({ from: table }) };
      window.Doke = { session: { getSession: () => (window.fake.logged ? { user: { id: 'me', role: window.fake.role } } : null) } };
    });
    await page.addScriptTag({ content: read('assets/js/core/order-turn.js') });
    await page.addScriptTag({ content: read('assets/js/pages/home-order-turn.js') });
    const show = (changes) => page.evaluate(async (value) => {
      Object.assign(window.fake, value);
      await window.KontratHomeOrderTurn.refresh();
      const link = document.querySelector('[data-home-turn]');
      return link.parentElement.hidden ? '' : link.textContent;
    }, changes);

    // Cliente: proposta para pagar e conclusão para confirmar. O pedido sem resposta não conta.
    assert.strictEqual(await show({}), '2 pedidos esperam você');
    assert.strictEqual(await show({ completions: [] }), '1 pedido espera você');
    // Profissional: aceito sem proposta é a vez dele.
    assert.strictEqual(await show({ role: 'professional' }), '2 pedidos esperam você');
    // Erro não troca o que está na tela; sem conta, o aviso some.
    assert.strictEqual(await show({ error: { message: 'x' } }), '2 pedidos esperam você');
    assert.strictEqual(await show({ error: null, logged: false }), '');
    console.log('PASS aviso de pedidos no Início');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
