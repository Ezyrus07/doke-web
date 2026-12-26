'use strict';

const assert = require('node:assert/strict');
const { listDisputes } = require('../backend/modules/wallet/wallet-service');

const id = (suffix) => '00000000-0000-4000-8000-0000000000' + suffix;
const dispute = { id: id('01'), order_id: id('02'), client_id: id('03'), professional_id: id('04') };
const conversationId = id('05');
const admin = { id: id('06'), role: 'admin', status: 'active' };

function createCaseStore() {
  const filters = [];
  const rows = {
    payment_disputes: dispute,
    orders: { id: dispute.order_id, title: 'Pedido do caso' },
    budgets: [],
    receipts: [{ id: id('07'), order_id: dispute.order_id, user_id: dispute.client_id, gross_amount_cents: 12000 }],
    payments: [{ id: id('09'), status: 'held', charged_amount_cents: 12000 }],
    conversations: [{ id: conversationId }],
    messages: [{ id: id('08'), sender_id: dispute.client_id, body: 'Mensagem do caso' }]
  };
  return {
    filters,
    from(table) {
      assert.ok(Object.hasOwn(rows, table));
      const result = { data: rows[table], error: null };
      return {
        select() { return this; },
        order() { return this; },
        limit() { return this; },
        eq(field, value) { filters.push([table, field, value]); return this; },
        neq(field, value) { filters.push([table, field, value]); return this; },
        async maybeSingle() { return result; },
        then(resolve) { return Promise.resolve(result).then(resolve); }
      };
    }
  };
}

async function main() {
  for (const actor of [
    { ...admin, role: 'support' }, { ...admin, role: 'client' }, { ...admin, status: 'suspended' }
  ]) {
    await assert.rejects(
      listDisputes({ query: { caseId: dispute.id, caseView: 'conversation' } }, actor),
      { status: 403 }
    );
  }

  const store = createCaseStore();
  const query = (caseView) => listDisputes({ query: { caseId: dispute.id, caseView }, serviceSupabase: store }, admin);
  assert.equal((await query('order')).caseContext.order.id, dispute.order_id);
  assert.equal((await query('receipt')).caseContext.receipts[0].grossAmount, 120);
  assert.equal((await query('receipt')).caseContext.payments[0].charged_amount_cents, 12000);
  assert.deepEqual((await query('conversation')).caseContext.messages.map(({ author, body }) => ({ author, body })), [
    { author: 'Cliente', body: 'Mensagem do caso' }
  ]);
  for (const filter of [
    ['payment_disputes', 'id', dispute.id],
    ['orders', 'id', dispute.order_id],
    ['budgets', 'order_id', dispute.order_id],
    ['budgets', 'professional_id', dispute.professional_id],
    ['receipts', 'order_id', dispute.order_id],
    ['receipts', 'user_id', dispute.client_id],
    ['payments', 'order_id', dispute.order_id],
    ['payments', 'client_id', dispute.client_id],
    ['payments', 'professional_id', dispute.professional_id],
    ['conversations', 'order_id', dispute.order_id],
    ['conversations', 'client_id', dispute.client_id],
    ['conversations', 'professional_id', dispute.professional_id],
    ['messages', 'conversation_id', conversationId],
    ['messages', 'status', 'removed']
  ]) assert.ok(store.filters.some((actual) => actual.join('|') === filter.join('|')), filter.join(' '));
  console.log('Admin dispute context is restricted to active administrators and records linked to the case.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
