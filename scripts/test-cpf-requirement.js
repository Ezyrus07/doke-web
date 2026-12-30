'use strict';
// CPF pedido uma vez: para comprar, alugar e aprovar um serviço. O banco é quem manda; a tela só pergunta.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent('<!doctype html><body></body>');
  await page.addScriptTag({ content: read('assets/js/ui/system-dialog.js') });
  await page.addScriptTag({ content: read('assets/js/components/cpf-dialog.js') });
  await page.evaluate(() => {
    window.state = { needed: true, missing: false, saved: [] };
    window.DokeSupabase = { getClient: () => ({ rpc: async (name, args) => {
      if (name === 'my_cpf') return window.state.missing ? { error: { message: 'sem a função' } } : { data: { needed: window.state.needed } };
      window.state.saved.push(args.p_cpf);
      return args.p_cpf === '111' ? { error: { message: 'DOKE_CPF_INVALID' } } : { data: { needed: false } };
    } }) };
    window.ask = () => { window.answer = undefined; window.KontratCpf.ensure().then((ok) => { window.answer = ok; }); };
  });
  const answer = () => page.waitForFunction(() => window.answer !== undefined).then(() => page.evaluate(() => window.answer));
  const input = page.locator('[data-doke-dialog-input]');
  const confirm = page.locator('[data-doke-dialog-confirm]');

  await page.evaluate(() => window.ask());
  await input.fill('111');
  assert.strictEqual(await input.getAttribute('inputmode'), 'numeric', 'o teclado do celular deve ser o de números');
  await confirm.click();
  await page.getByText('Esse CPF não confere').waitFor();
  await input.fill('529.982.247-25');
  await confirm.click();
  assert.strictEqual(await answer(), true, 'CPF aceito segue a compra');
  assert.deepStrictEqual(await page.evaluate(() => window.state.saved), ['111', '529.982.247-25']);

  await page.evaluate(() => window.ask());
  await page.locator('[data-doke-dialog-dismiss]').click();
  assert.strictEqual(await answer(), false, 'quem desiste não segue');

  for (const change of ["state.needed = false", "state.needed = true; state.missing = true"]) {
    await page.evaluate(change);
    await page.evaluate(() => window.ask());
    assert.strictEqual(await answer(), true, 'sem precisar (ou sem o banco novo) não pergunta');
  }
  await browser.close();

  // Os três caminhos perguntam antes de gravar.
  for (const [file, call] of [['assets/js/components/cart.js', 'create_product_orders'], ['assets/js/components/rental-box.js', "'request_rental'"],
    ['assets/js/services/orders-service.js', "'approveProposal', getApiCommandPayload"]]) {
    const source = read(file);
    const ask = source.indexOf('KontratCpf');
    assert.ok(ask > 0 && ask < source.indexOf(call), `${file} não pede o CPF antes`);
  }
  // Toda página que compra, aluga ou aprova carrega a janela.
  for (const file of fs.readdirSync(root).filter((name) => name.endsWith('.html'))) {
    const html = read(file);
    // pagamento-profissional não tem botão de aprovar; só lê o pedido.
    if (file === 'pagamento-profissional.html') { assert.ok(!html.includes('approveProposal')); continue; }
    if (/components\/(cart|rental-box)\.js|services\/orders-service\.js/.test(html)) assert.ok(html.includes('components/cpf-dialog.js'), `${file} sem a janela do CPF`);
  }
  // Pagar um serviço por fora da aprovação (cobrança) também pergunta.
  assert.ok(read('assets/js/components/payment/test-payment-dialog.js').includes('KontratCpf.ensure'), 'o pagamento não pede o CPF');
  const sql = read('supabase/migrations/20261230290000_account_cpf.sql');
  for (const table of ['public.product_orders', 'public.rental_requests', 'private.order_proposal_approvals', 'public.payments']) {
    assert.ok(new RegExp(`before insert on ${table.replace('.', '\\.')}`).test(sql), `o banco não exige CPF em ${table}`);
  }
  console.log('CPF requirement: PASS');
})().catch((error) => { console.error(error.message); process.exit(1); });
