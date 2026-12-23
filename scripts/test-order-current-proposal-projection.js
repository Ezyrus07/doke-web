const assert = require('node:assert/strict');
const { getOrder, listOrders, readDisputeProposalHistory } = require('../backend/modules/orders/orders-service');

const order = {
  id: '12345678-1234-4234-8234-123456789abc',
  client_id: 'client',
  professional_id: 'professional',
  status: 'quoted'
};
const actor = { id: order.client_id, role: 'client' };
const current = { id: 'current', order_id: order.id, professional_id: order.professional_id,
  created_at: '2026-12-20T15:00:00Z', amount_cents: 13000, status: 'sent' };
const history = [
  { ...current, id: 'refused', created_at: '2026-12-20T17:00:00Z', status: 'declined', decline_reason: 'Rever o escopo' },
  { ...current, id: 'superseded', created_at: '2026-12-20T16:00:00Z', status: 'cancelled' }
];

function context(rows) {
  return { supabase: { from(table) {
    if (table === 'orders') return { select() { return this; }, eq() { return this; },
      order: async () => ({ data: [order] }), maybeSingle: async () => ({ data: order }) };
    if (table === 'budgets') return { select() { return this; }, in() { return this; }, eq() { return this; },
      order() { return this; }, then(resolve) { return Promise.resolve({ data: rows }).then(resolve); } };
    if (table === 'order_status_history') return { select() { return this; }, in() { return this; }, eq() { return this; },
      order: async () => ({ data: [] }) };
    assert.equal(table, 'order_list_removals');
    return { select() { return this; }, eq: async () => ({ data: [] }) };
  } } };
}

async function main() {
  for (const [rows, expected] of [
    [[...history, current], 'current'],
    [history, null],
    [[...history, current, { ...current, id: 'ambiguous' }], null]
  ]) {
    const supabase = context(rows);
    const detail = await getOrder(supabase, actor, order.id);
    const list = await listOrders(supabase, actor);
    assert.equal(detail.order.budget?.id ?? null, expected);
    assert.equal(list.orders[0].budget?.id ?? null, expected);
  }
  const historyContext = { ...context([...history, current]), query: { includeProposalHistory: 'true' } };
  const withHistory = await getOrder(historyContext, actor, order.id);
  assert.equal(withHistory.order.budget.id, 'current');
  assert.deepEqual(withHistory.order.proposalHistory.map(({ id, status, declineReason }) => [id, status, declineReason]), [
    ['refused', 'declined', 'Rever o escopo'], ['superseded', 'cancelled', ''], ['current', 'sent', '']
  ]);
  await assert.rejects(getOrder(historyContext, { ...actor, id: 'other-client' }, order.id), { status: 403 });
  order.status = 'in_progress';
  const paid = await getOrder(context([...history, { ...current, status: 'accepted' }]), actor, order.id);
  assert.equal(paid.order.budget?.id, 'current');
  const disputeRevisions = await readDisputeProposalHistory(
    context([...history, { ...current, status: 'accepted' }]).supabase,
    { ...order, status: 'disputed' }
  );
  assert.deepEqual(disputeRevisions.map(({ id, current: vigente, declineReason }) => [id, vigente, declineReason]), [
    ['refused', false, 'Rever o escopo'], ['superseded', false, ''], ['current', true, '']
  ]);
  order.professional_id = null;
  order.status = 'cancelled';
  assert.deepEqual((await getOrder(historyContext, actor, order.id)).order.proposalHistory, []);
  console.log('Current proposal projection: PASS');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
