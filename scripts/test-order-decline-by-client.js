'use strict';
// Recusar proposta / cancelar: o cliente dono só antes de pagar; o profissional continua como antes.
const assert = require('node:assert/strict');
const { declineOrder } = require('../backend/modules/orders/orders-service');
const ID = '11111111-1111-4111-8111-111111111111';
function fake(status, rpcError) {
  const calls = [];
  const row = { id: ID, client_id: 'cli', professional_id: 'pro', status };
  const query = { select: () => query, eq: () => query, maybeSingle: () => Promise.resolve({ data: row }) };
  return { calls, from: () => query, rpc(name, args) {
    calls.push(args);
    return Promise.resolve(rpcError ? { error: { message: rpcError } } : { data: { ...row, status: args.p_next_status } });
  } };
}
const actor = (id, role) => ({ id, role, status: 'active' });
const client = actor('cli', 'client');
const professional = actor('pro', 'professional');
(async () => {
  for (const status of ['requested', 'accepted', 'quoted']) {
    const supabase = fake(status);
    const result = await declineOrder({ supabase, body: {} }, client, ID);
    assert.equal(result.status, 'cancelled', status);
    assert.equal(supabase.calls[0].p_note, 'Pedido cancelado pelo cliente.');
  }
  // Uma conta profissional que contratou o serviço é o cliente deste pedido.
  assert.equal((await declineOrder({ supabase: fake('quoted'), body: {} }, actor('cli', 'professional'), ID)).status, 'cancelled');
  assert.equal((await declineOrder({ supabase: fake('in_progress'), body: {} }, professional, ID)).status, 'cancelled');
  for (const status of ['in_progress', 'completed', 'disputed']) {
    const supabase = fake(status);
    await assert.rejects(declineOrder({ supabase, body: {} }, client, ID), (e) => e.status === 409, status);
    assert.equal(supabase.calls.length, 0);
  }
  for (const outsider of [actor('outro', 'client'), actor('outro', 'professional')]) {
    const supabase = fake('quoted');
    await assert.rejects(declineOrder({ supabase, body: {} }, outsider, ID), (e) => e.status === 403);
    assert.equal(supabase.calls.length, 0);
  }
  await assert.rejects(declineOrder({ supabase: fake('quoted', 'DOKE_ORDER_PAYMENT_HELD'), body: {} }, client, ID),
    (e) => e.code === 'DOKE_ORDER_PAYMENT_HELD' && e.status === 409);
  // Sem chave de repetição o servidor recusa o comando do botão.
  assert.match(require('fs').readFileSync('assets/js/services/orders-service.js', 'utf8'), /apiPayload\.idempotencyKey = extractIdempotencyKey\(apiPayload\) \|\| createCommandKey/);
  console.log('PASS order decline by client');
})().catch((error) => { console.error(error); process.exit(1); });
