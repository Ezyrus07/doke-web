'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const migration = [137, 138, 139, 140, 141, 142, 143, 144]
  .map((number) => fs.readdirSync(path.join(root, 'supabase/migrations'))
    .find((file) => file.startsWith(`${number}_staging_finance_sandbox`)))
  .map((file) => read(`supabase/migrations/${file}`))
  .join('\n');
const edge = read('supabase/functions/staging-finance-sandbox/index.ts');
const operations = read('supabase/functions/staging-finance-sandbox/operations.mjs');
const config = read('assets/js/core/supabase-config.js');
const finance = read('assets/js/repositories/finance-repository.js');
const payments = read('assets/js/services/payment-service.js');
const transactionalCanary = read('supabase/tests/013_staging_finance_sandbox_authority_validation.sql');
const cleanupRunbook = read('supabase/tests/014_staging_finance_sandbox_runtime_cleanup.sql');

assert(migration.includes('execute_staging_finance_sandbox_internal'), 'Sandbox dispatcher migration is missing.');
assert(migration.includes("doke_project_url") && migration.includes('zwkczgewzbsorbrjuzpb'), 'Database sandbox must be pinned to the staging project URL.');
assert(migration.includes("v_action not in ('hold_payment', 'request_completion', 'release_payment')"), 'Sandbox action allowlist is incomplete.');
assert(migration.includes('record_order_payment') && migration.includes('register_order_receivable') && migration.includes('release_order_receivable'), 'Sandbox must reuse the canonical finance ledger functions.');
assert(migration.includes('revoke all on function public.execute_staging_finance_sandbox_internal'), 'Dispatcher must be revoked from browser roles.');
assert(migration.includes('grant execute on function public.execute_staging_finance_sandbox_internal') && migration.includes('to service_role'), 'Dispatcher must be service-role-only.');
assert(!migration.includes('grant execute on function public.execute_staging_finance_sandbox_internal(uuid, text, jsonb)\n  to authenticated'), 'Authenticated role must never execute the internal dispatcher directly.');

assert(edge.includes('authClient.auth.getUser()'), 'Edge Function must derive the actor from a validated user JWT.');
assert(edge.includes('projectRefFromUrl(supabaseUrl) !== STAGING_PROJECT_REF'), 'Edge Function must fail closed outside staging.');
assert(edge.includes('p_actor_id: actor.id'), 'Edge Function must supply the server-derived actor id.');
assert(!edge.includes('body.actorId') && !edge.includes('payload.actorId'), 'Actor id must not be accepted from the request body.');
assert(operations.includes("['request_order_completion', 'approve_order_completion', 'contest_order_completion', 'respond_contest', 'accept_contest', 'withdraw_contest', 'create_charge', 'pay_charge', 'pay_quote', 'hold_payment', 'request_completion', 'release_payment']"), 'Edge action allowlist is incomplete.');

// Cobrança extra: tabela própria, só leitura para participantes, escrita só pelo servidor.
const extraCharge = read('supabase/migrations/20261212130000_staging_finance_sandbox_extra_charge.sql');
assert(extraCharge.includes('alter table public.order_charges enable row level security;'), 'Charges must have RLS.');
assert(extraCharge.includes('revoke all on table public.order_charges from public, anon, authenticated;'), 'Browser roles must not write charges.');
assert(extraCharge.includes('DOKE_FINANCE_SANDBOX_PROFESSIONAL_REQUIRED') && extraCharge.includes('DOKE_FINANCE_SANDBOX_CLIENT_REQUIRED'), 'Charge actors must be checked.');

// Conclusão: registro só do servidor e trava de status no banco.
const completion = read('supabase/migrations/20261212150000_staging_finance_sandbox_order_completion.sql');
assert(completion.includes('revoke all on table public.order_completions from public, anon, authenticated;'), 'Browser roles must not write completions.');
assert(completion.includes('DOKE_ORDER_APPROVAL_REQUIRED') && completion.includes('DOKE_ORDER_PAYMENT_REQUIRED'), 'Status changes must require payment and approval.');

const quotePayment = read('supabase/migrations/20261212120000_staging_finance_sandbox_quote_payment.sql');
assert(quotePayment.includes('p_actor_id <> v_order.client_id'), 'Only the order client may pay a quote.');
assert(quotePayment.includes('p_gross_amount_cents := v_budget.amount_cents'), 'Quote amount must come from the stored budget.');
assert.deepStrictEqual(quotePayment.match(/p_payload\s*->>\s*'\w+'/g), ["p_payload ->> 'orderId'", "p_payload ->> 'expectedAmountCents'"], 'Quote payment may read only the order id and the displayed amount.');
// A forma de pagamento é a única entrada nova, e só entre dois valores.
const paymentMethod = read('supabase/migrations/20261213200000_staging_finance_sandbox_payment_method.sql');
assert.deepStrictEqual([...new Set(paymentMethod.match(/p_payload\s*->>\s*'\w+'/g))].sort(),
  ["p_payload ->> 'chargeId'", "p_payload ->> 'expectedAmountCents'", "p_payload ->> 'method'", "p_payload ->> 'orderId'"]);
assert(paymentMethod.includes("v_method not in ('pix', 'credit_card')"));
// A versão da proposta também segue, só para o banco recusar se não for a atual.
assert(finance.includes("var invoice = { orderId: orderId, expectedAmountCents: expectedAmountCents, method: method };\n    if (budgetId) invoice.budgetId = budgetId;") || finance.includes("var invoice = { orderId: orderId, expectedAmountCents: expectedAmountCents, method: method };\r\n    if (budgetId) invoice.budgetId = budgetId;"), 'Frontend must send only the order id, the displayed amount and the proposal version.');
assert(read('supabase/migrations/20261221043000_proposal_version_rejection.sql').includes('v_budget.id::text is distinct from v_expected_budget'), 'The server must refuse an outdated proposal version.');

assert(config.includes('financeSandboxEnabled: true'), 'Staging frontend must explicitly opt in to the finance sandbox.');
assert(config.includes('financeSandboxFunction: "staging-finance-sandbox"'), 'Staging frontend must name the sandbox Edge Function explicitly.');
assert(finance.includes("FINANCE_SANDBOX_PROJECT_REF = 'zwkczgewzbsorbrjuzpb'"), 'Frontend sandbox adapter must be pinned to staging.');
assert(finance.includes("client.functions.invoke(functionName"), 'Frontend must invoke the Edge Function instead of finance RPCs directly.');
assert(!finance.includes("callRpc('record_order_payment'"), 'Browser must not call payment materialization RPC directly.');
assert(!finance.includes("callRpc('register_order_receivable'"), 'Browser must not call receivable materialization RPC directly.');
assert(!finance.includes("callRpc('release_order_receivable'"), 'Browser must not release escrow directly.');
assert(payments.includes('confirmSandboxPaymentFlow'), 'Payment confirmation must route through the staging sandbox.');
assert(payments.includes('requestSandboxCompletionFlow'), 'Completion request must route through the staging sandbox.');
assert(payments.includes('releaseSandboxCompletionFlow'), 'Payment release must route through the staging sandbox.');
assert(transactionalCanary.includes("'assertions', 15"), 'Transactional canary must preserve the 15-assertion evidence contract.');
assert(transactionalCanary.includes('rollback;'), 'Transactional canary must always roll back.');
assert(cleanupRunbook.includes("finance_runtime_order_%"), 'Runtime cleanup must stay scoped to the dedicated canary namespace.');
assert(cleanupRunbook.includes('delete from public.wallet_receivables') && cleanupRunbook.includes('delete from public.transactions') && cleanupRunbook.includes('delete from public.payments'), 'Runtime cleanup must dismantle the ledger in referential order.');

console.log('Staging finance sandbox authority contract passed.');
