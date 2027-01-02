'use strict';
// Vários endereços: usar um guardado, apagar (com confirmação), adicionar outro, erro, e banco sem a tabela nova.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const address = (street, extra) => ({ recipient: 'Ana Souza', postal_code: '41810000', street, number: '5', complement: null, district: 'Pituba', city: 'Salvador', state: 'BA', ...extra });

const fake = ({ missing, fail, extra }) => {
  const db = { current: window.__start.current, others: window.__start.others.slice(0, extra) };
  window.__calls = [];
  const answer = (data, error = null) => ({ data: error ? null : data, error });
  const offline = { message: 'fora do ar' };
  window.__api = {
    from: (table) => {
      let write = null; let id = null;
      const run = () => {
        if (table === 'saved_addresses' && missing) return answer(null, { code: '42P01', message: 'relation does not exist' });
        if (write) window.__calls.push([table, write[0]]);
        if (write && fail) return answer(null, offline);
        if (table === 'delivery_addresses') { if (write) db.current = { ...write[1] }; return answer(db.current ? [db.current] : []); }
        if (write?.[0] === 'insert') { const row = { id: 'novo', ...write[1] }; db.others.push(row); return answer([row]); }
        if (write?.[0] === 'delete') db.others = db.others.filter((row) => row.id !== id);
        return answer(db.others);
      };
      const query = {
        select: () => query, order: () => query, insert: (value) => { write = ['insert', value]; return query; },
        update: (value) => { write = ['update', value]; return query; }, delete: () => { write = ['delete']; return query; },
        eq: (column, value) => { if (column === 'id') id = value; return query; },
        then: (ok, no) => Promise.resolve(run()).then(ok, no)
      };
      return query;
    },
    rpc: async (name, args) => {
      window.__calls.push(['rpc', name]);
      if (fail) return answer(null, offline);
      const at = db.others.findIndex((row) => row.id === args.p_address);
      const next = db.others[at];
      if (db.current) db.others[at] = { ...db.current, id: next.id }; else db.others.splice(at, 1);
      db.current = { ...next };
      return answer(null);
    }
  };
};

(async () => {
  const browser = await chromium.launch();
  const open = async (options = {}, width = 390) => {
    const page = await browser.newPage({ viewport: { width, height: 800 }, locale: 'pt-BR' });
    await page.setContent('<!doctype html><meta charset="utf-8"><body><div id="box"></div></body>');
    for (const css of ['assets/css/core/tokens.css', 'assets/css/components/delivery-address.css']) await page.addStyleTag({ path: path.join(root, css) });
    await page.evaluate((start) => { window.__start = start; }, { current: address('Rua Em Uso'), others: [1, 2, 3, 4, 5].map((n) => address('Rua ' + n, { id: 'a' + n })) });
    await page.evaluate(fake, { extra: 1, ...options });
    await page.addScriptTag({ path: path.join(root, 'assets/js/components/delivery-address.js') });
    await page.evaluate(() => {
      window.__changed = 0;
      document.getElementById('box').append(window.KontratDeliveryAddress.box(window.__api, 'u1', window.__start.current, () => { window.__changed += 1; }));
    });
    return page;
  };
  const streets = (page) => page.locator('.delivery-address__saved').evaluateAll((cards) => cards.map((card) => card.querySelectorAll('p')[1].textContent));
  const more = (page) => page.getByRole('button', { name: 'Adicionar outro endereço' });
  try {
    let page = await open();
    await page.getByRole('button', { name: 'Usar este' }).waitFor({ timeout: 5000 });
    assert.deepEqual(await streets(page), ['Rua Em Uso, 5', 'Rua 1, 5']);
    assert.deepEqual(await page.locator('.delivery-address__tag').allTextContents(), ['Em uso']);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'cabe no celular');
    await page.getByRole('button', { name: 'Usar este' }).click();
    await page.waitForFunction(() => document.querySelector('.delivery-address__saved p:nth-of-type(2)').textContent === 'Rua 1, 5');
    assert.deepEqual(await streets(page), ['Rua 1, 5', 'Rua Em Uso, 5']);
    assert.equal(await page.evaluate(() => window.__changed), 2, 'o carrinho é avisado da troca');

    await page.getByRole('button', { name: 'Apagar' }).click();
    assert.equal(await page.evaluate(() => window.__calls.some(([, kind]) => kind === 'delete')), false, 'um toque só não apaga');
    await page.getByRole('button', { name: 'Apagar mesmo?' }).click();
    await page.getByRole('button', { name: 'Usar este' }).waitFor({ state: 'detached' });
    assert.deepEqual(await streets(page), ['Rua 1, 5']);

    await more(page).click();
    for (const [label, value] of [['Quem recebe', 'Ana Souza'], ['CEP', '41830260'], ['Rua', 'Rua Nova'], ['Número', '9'], ['Bairro', 'Pituba'], ['Cidade', 'Salvador'], ['Estado (sigla)', 'BA']]) await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByRole('button', { name: 'Salvar endereço' }).click();
    await page.getByRole('button', { name: 'Usar este' }).waitFor();
    assert.deepEqual(await streets(page), ['Rua Nova, 9', 'Rua 1, 5'], 'o novo já fica em uso e o anterior é guardado');
    await more(page).click();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    assert.equal(await page.getByLabel('Rua', { exact: true }).count(), 0);
    await page.close();

    page = await open({ extra: 5 });
    await page.getByRole('button', { name: 'Usar este' }).first().waitFor();
    assert.equal(await more(page).count(), 0, 'com cinco guardados não oferece mais um');
    await page.close();

    page = await open({ fail: true });
    await page.getByRole('button', { name: 'Usar este' }).click();
    await page.getByRole('alert').filter({ hasText: 'Não foi possível' }).waitFor();
    assert.deepEqual(await streets(page), ['Rua Em Uso, 5', 'Rua 1, 5']);
    await page.close();

    page = await open({ missing: true }, 1366);
    await page.waitForTimeout(500);
    assert.deepEqual(await streets(page), ['Rua Em Uso, 5'], 'sem a tabela nova a tela segue como antes');
    assert.equal(await more(page).count(), 0);
    await page.close();
    console.log('PASS vários endereços');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
