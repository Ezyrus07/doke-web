'use strict';

// Executa os repositórios como o navegador faz, com um Supabase falso, e confere que o chat
// usa o nome que eles realmente expõem.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const CLIENT_ID = '11111111-1111-4111-8111-111111111111';
const ORDER_ID = '22222222-2222-4222-8222-222222222222';
const calls = [];
let response = { data: { updated: true }, error: null };

const paymentRow = {
  id: '33333333-3333-4333-8333-333333333333', external_id: 'sandbox_payment_a', order_id: ORDER_ID,
  client_id: CLIENT_ID, status: 'held', escrow_status: 'held', charged_amount_cents: 28000, metadata: {}
};
const client = {
  auth: {
    getSession: async () => ({ data: { session: { user: { id: CLIENT_ID } } }, error: null }),
    getUser: async () => ({ data: { user: { id: CLIENT_ID } }, error: null })
  },
  from: () => ({ select: () => ({ order: async () => ({ data: [paymentRow], error: null }) }) }),
  functions: { invoke: async (name, options) => { calls.push({ name, body: options.body }); return response; } }
};

const storage = new Map();
const localStorage = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key)
};
const window = {
  localStorage,
  sessionStorage: localStorage,
  DOKE_SUPABASE_CONFIG: { enabled: true, url: 'https://zwkczgewzbsorbrjuzpb.supabase.co', anonKey: 'test', financeSandboxEnabled: true },
  supabase: { createClient: () => client },
  DokeSupabase: { getClient: () => client },
  addEventListener() {},
  dispatchEvent() {}
};
window.window = window;
const context = vm.createContext({ window, localStorage, console, setTimeout, clearTimeout, CustomEvent: class {} });
['assets/js/repositories/wallet-repository.js', 'assets/js/repositories/finance-repository.js']
  .forEach((file) => vm.runInContext(read(file), context, { filename: file }));

(async () => {
  const finance = window.Doke.financeRepository;

  const page = read('assets/js/pages/mensagens.js');
  assert(!page.includes('repositories?.finance'), 'Chat must not read a repository name that does not exist.');
  assert(page.includes('window.Doke?.financeRepository'), 'Chat must use the exposed finance repository.');

  const checkout = read('assets/js/components/payment/test-payment-dialog.js');
  assert(page.includes('if (quoteMessage?.[VERIFIED_QUOTE]?.charge) openPaymentDialog(quoteMessage, "charge");'), 'Pay must open the charge payment dialog.');
  assert(page.includes('else if (quoteMessage?.[VERIFIED_QUOTE]) decideOrPayQuote(quoteMessage);'), 'Quote button must go through decide-or-pay.');
  const ordersPage = read('assets/js/services/orders-service.js');
  const approvalCapability = ordersPage.slice(
    ordersPage.indexOf('  function canApproveProposalVersion()'),
    ordersPage.indexOf('  function rejectProposal(')
  );
  const canApprove = new Function('getRuntimeConfig', 'shouldUseOrdersApi', 'root', approvalCapability + 'return canApproveProposalVersion;');
  for (const [environment, active, location, apiBaseUrl, expected] of [
    ['staging', true, 'https://preview.example', '/api/staging-gateway', true],
    ['staging', false, 'https://preview.example', '/api/staging-gateway', false],
    ['local', true, 'http://127.0.0.1:5501', 'http://127.0.0.1:8000', true],
    ['local', true, 'http://127.0.0.1:5501', 'https://api.example', false],
    ['production', true, 'https://example.com', '/api', false]
  ]) {
    const check = canApprove(() => ({ environment, apiBaseUrl }), () => active, { location: new URL(location) });
    assert.equal(check(), expected, environment + ' versioned approval capability');
  }
  assert(checkout.includes('order?.proposalDecision?.budgetId !== budgetId'), 'Checkout must wait for the canonical decision for the same budget.');
  assert(checkout.includes('finance.payQuoteSandbox(request.orderId, cents, chosen, budgetId)'), 'Payment dialog must pay the stored quote.');
  assert(checkout.includes('finance.payChargeSandbox(request.chargeId, cents, chosen)'), 'Payment dialog must pay the stored charge.');
  assert(page.includes('finance.createChargeSandbox(orderId,'), 'Charge must be created by the server.');

  assert(page.includes('finance.requestOrderCompletion(orderId)'), 'Completion must be requested on the server.');
  assert(page.includes('finance.approveOrderCompletion(orderId, cents, photoPath)'), 'Approval must send the total that was shown.');
  assert(page.includes('finance.contestOrderCompletion(orderId, reason, description, photoPath)'), 'Contest must go through the server.');
  assert(page.includes('finance.uploadOrderEvidence(orderId, file)'), 'Photo must be uploaded to the private bucket.');
  assert(page.includes('finance.respondContest(orderId, response, photoPath)'), 'The professional answer must go through the server.');
  assert(page.includes('finance.acceptContest(orderId)'), 'Accepting the problem must go through the server.');
  assert(!page.includes('finance.withdrawContest'), 'Only the Admin may resolve an active contest.');

  // O identificador apresentado acompanha o valor e a modalidade.
  const budgetId = 'ac545585-7d69-4c7a-887c-e31c2420136c';
  await finance.payQuoteSandbox(ORDER_ID, 28000, 'pix', budgetId);
  assert.strictEqual(calls[0].name, 'staging-finance-sandbox');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(calls[0].body)), {
    action: 'pay_quote', payload: { orderId: ORDER_ID, expectedAmountCents: 28000, method: 'pix', budgetId }
  });

  // O cartão só diz "pago" com estes três campos.
  const paid = (await finance.loadPayments({ fresh: true })).find((item) => String(item.orderId) === ORDER_ID);
  assert(paid, 'Payment row must be found by order id.');
  assert.strictEqual(paid.syncStatus, 'synced');
  assert.strictEqual(paid.status, 'held');

  // Recusa do servidor (inclui usuário sem permissão) chega como erro, não como pagamento.
  response = { data: { error: 'DOKE_FINANCE_SANDBOX_CLIENT_REQUIRED' }, error: null };
  await assert.rejects(finance.payQuoteSandbox(ORDER_ID, 28000), /DOKE_FINANCE_SANDBOX_CLIENT_REQUIRED/);

  console.log('Quote payment client runtime passed.');
})().catch((error) => { console.error(error); process.exit(1); });
