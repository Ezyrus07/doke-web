'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { createProviderEventLedger } = require('../../backend/modules/payments/provider-event-ledger');
const { createSignedWebhookIngestionHandler, signWebhook, reducePaymentState } = require('../../backend/modules/payments/provider-webhook-contract');
const { compareReconciliationSnapshots, buildReconciliationCase } = require('../../backend/modules/payments/payment-reconciliation-contract');

const quote = value => "'" + String(value).replaceAll("'", "''") + "'";
const json = value => quote(JSON.stringify(value)) + '::jsonb';

// Minimal PostgREST-shaped adapter for the real ledger. PostgreSQL owns uniqueness
// and permissions. Only the SQL transport and synthetic payload are fixtures.
function ledgerClient(sql) {
  return {
    from(table) {
      assert.equal(table, 'api_idempotency_keys');
      let operation = 'select';
      let payload;
      const filters = [];
      const filterColumns = new Set(['idempotency_key', 'request_hash']);
      const writeColumns = new Set([
        'idempotency_key', 'actor_id', 'action', 'entity_type', 'entity_id',
        'request_hash', 'status', 'response_body', 'expires_at', 'updated_at'
      ]);
      async function execute() {
        const where = filters.length ? ' where ' + filters.join(' and ') : '';
        let statement = 'select * from public.api_idempotency_keys' + where;
        if (operation !== 'select') {
          const columns = Object.keys(payload);
          assert.ok(columns.every(column => writeColumns.has(column)));
          const record = 'jsonb_populate_record(null::public.api_idempotency_keys, ' + json(payload) + ')';
          statement = operation === 'insert'
            ? `insert into public.api_idempotency_keys (${columns.join(', ')}) select ${columns.join(', ')} from ${record} returning *`
            : `update public.api_idempotency_keys set (${columns.join(', ')}) =
                (select ${columns.join(', ')} from ${record})${where} returning *`;
        }
        try {
          const value = await sql(`set role service_role; with result as (${statement}) select row_to_json(result) from result;`);
          return { data: value ? JSON.parse(value) : null, error: null };
        } catch (error) { return { data: null, error }; }
      }
      const query = {
        select() { return query; },
        eq(column, value) { assert.ok(filterColumns.has(column)); filters.push(column + ' = ' + quote(value)); return query; },
        insert(value) { operation = 'insert'; payload = value; return query; },
        update(value) { operation = 'update'; payload = value; return query; },
        maybeSingle: execute,
        then(resolve, reject) { return execute().then(resolve, reject); }
      };
      return query;
    }
  };
}

async function testWebhook(sql) {
  const secret = 'local-only-payment-fixture-secret';
  const now = Math.floor(Date.now() / 1000);
  const timestamp = new Date(now * 1000).toISOString();
  const provider = 'fixture-adapter';
  const payload = {
    id: 'held-event', type: 'payment.held', createdAt: timestamp,
    data: { intentKey: 'fixture-intent', providerIntentId: 'provider-fixture', orderId: 'order-fixture', paymentId: 'payment-fixture' }
  };
  const handler = createSignedWebhookIngestionHandler({
    now, resolveSecret: () => secret,
    normalizeEvent: ({ provider, payload }) => ({
      provider, eventId: payload.id, type: payload.type, occurredAt: payload.createdAt, data: payload.data
    }),
    eventLedger: createProviderEventLedger({ serviceSupabase: ledgerClient(sql), now: timestamp }),
    async applyEvent(event) {
      if (event.eventId === 'failed-event') throw Object.assign(new Error('Synthetic failure before effect'), { code: 'FIXTURE_FAILURE' });
      const transition = reducePaymentState('authorized', event);
      // No uniqueness here. The test detects any duplicate invocation of the effect.
      await sql(`insert into fixture_payment_effects values (${quote(event.eventId)}, ${quote(transition.nextState)});`);
      return { state: transition.nextState };
    }
  });
  const request = (body, signature) => {
    const rawBody = JSON.stringify(body);
    return handler({ provider, rawBody, signatureHeader: signature || signWebhook(rawBody, secret, now) });
  };
  await assert.rejects(request(payload, signWebhook(JSON.stringify(payload), 'different-local-test-secret', now)),
    { code: 'DOKE_PAYMENT_WEBHOOK_SIGNATURE_INVALID' });
  assert.equal(await sql('select count(*) from api_idempotency_keys;'), '0');
  const results = await Promise.allSettled([request(payload), request(payload)]);
  assert.equal(results.filter(result => result.status === 'fulfilled' && !result.value.replayed).length, 1);
  for (const result of results.filter(result => result.status === 'rejected')) {
    assert.equal(result.reason.code, 'DOKE_PAYMENT_PROVIDER_EVENT_IN_PROGRESS');
  }
  assert.equal((await request(payload)).replayed, true);
  await assert.rejects(request({ ...payload, data: { ...payload.data, paymentId: 'different-fixture' } }),
    { code: 'DOKE_PAYMENT_PROVIDER_EVENT_CONFLICT' });
  const failed = { ...payload, id: 'failed-event' };
  await assert.rejects(request(failed), { code: 'FIXTURE_FAILURE' });
  await assert.rejects(request(failed), { code: 'DOKE_PAYMENT_PROVIDER_EVENT_PREVIOUSLY_FAILED' });
  await sql(`alter table api_idempotency_keys add constraint fixture_ledger_failure
    check (idempotency_key <> 'pay:webhook:fixture-adapter:lost-record' or status <> 'succeeded');`);
  const lostRecord = { ...payload, id: 'lost-record' };
  await assert.rejects(request(lostRecord), /fixture_ledger_failure/);
  await assert.rejects(request(lostRecord), { code: 'DOKE_PAYMENT_PROVIDER_EVENT_PREVIOUSLY_FAILED' });
  assert.equal(await sql(`select string_agg(status, ',' order by status) from api_idempotency_keys;`), 'failed,failed,succeeded');
  assert.equal(await sql(`select string_agg(event_id || ':' || state, ',' order by event_id) from fixture_payment_effects;`),
    'held-event:held,lost-record:held');
}

async function testReconciliation(sql) {
  const readBalances = () => sql(`select row_to_json(wallets) from wallets order by user_id;`);
  const balances = await readBalances();
  const observedAt = new Date().toISOString();
  const snapshot = {
    provider: 'fixture-adapter', intentKey: 'fixture-intent', providerIntentId: 'provider-fixture',
    orderId: 'order-fixture', paymentId: 'payment-fixture', state: 'held', currency: 'BRL',
    grossAmountCents: 1000, feeAmountCents: 100, netAmountCents: 900, observedAt, providerUpdatedAt: observedAt
  };
  const internalSnapshot = { ...snapshot, authority: 'doke', eventLedgerStatus: 'succeeded' };
  const providerSnapshot = { ...snapshot, authority: 'provider', eventLedgerStatus: 'not_applicable' };
  const matched = compareReconciliationSnapshots({ internalSnapshot, providerSnapshot, detectedAt: observedAt });
  assert.equal(matched.matched, true);
  const mismatch = compareReconciliationSnapshots({
    internalSnapshot, providerSnapshot: { ...providerSnapshot, grossAmountCents: 2000, netAmountCents: 1900 }, detectedAt: observedAt
  });
  const candidate = buildReconciliationCase(mismatch);
  assert.equal(candidate.severity, 'critical');
  assert.equal(candidate.directMoneyMutationAllowed, false);
  const enqueue = () => sql(`insert into private.payment_reconciliation_cases
    (case_key, status, severity, reason_code, comparison_fingerprint_sha256, revision)
    values (${quote(candidate.caseKey)}, 'open', 'critical', 'gross_amount_mismatch', ${quote(candidate.comparisonFingerprint)}, 1)
    on conflict (case_key) do nothing returning id;`);
  const created = (await Promise.all([enqueue(), enqueue()])).filter(Boolean);
  assert.equal(created.length, 1);
  assert.equal(await enqueue(), '');
  // Exercise optimistic revision and atomic audit persistence against the real A08 tables.
  const triage = () => sql(`with updated as (
      update private.payment_reconciliation_cases set status = 'triaged', revision = 2
      where id = ${quote(created[0])} and revision = 1 returning id
    )
    insert into private.payment_reconciliation_audit_events
      (case_id, event_type, actor_type, previous_revision, next_revision, evidence_hash_sha256)
    select id, 'triaged', 'system', 1, 2, ${quote(candidate.comparisonFingerprint)} from updated returning id;`);
  assert.equal((await Promise.all([triage(), triage()])).filter(Boolean).length, 1);
  assert.equal(await triage(), '');
  assert.equal(await sql(`select count(*) from private.payment_reconciliation_audit_events;`), '1');
  assert.equal(await readBalances(), balances);
}

async function testAdministrativeDecision(sql, fixture) {
  const operator = randomUUID();
  const support = randomUUID();
  const inactive = randomUUID();
  await sql(`insert into users values ('${operator}', 'admin', 'active'), ('${support}', 'support', 'active'), ('${inactive}', 'admin', 'inactive');`);
  for (const [decision, opposite, status, receipt, credit, actor, scenario] of [
    ['release', 'refund', 'released', 'available', 900, operator, 'rollback'],
    ['refund', 'release', 'refunded', 'refunded', 0, support, 'unprojected'],
    ['release', 'refund', 'released', 'available', 900, operator, 'historical']
  ]) {
    const orderId = await fixture.heldOrder();
    await fixture.command(fixture.professional, 'request_order_completion', { orderId });
    if (scenario === 'unprojected') {
      // The wallet command can leave the order in progress after recording the response.
      await sql(`insert into payment_disputes(order_id, client_id, professional_id, opened_by, reason, payment_id, transaction_id, status)
        select p.order_id, p.client_id, p.professional_id, p.client_id, 'Synthetic wallet dispute', p.id, t.id, 'responded'
        from payments p join transactions t on t.payment_id = p.id where p.order_id = '${orderId}';
        update wallet_receivables set status = 'blocked' where transaction_id in
          (select id from transactions where order_id = '${orderId}');`);
    } else {
      await fixture.command(fixture.client, 'contest_order_completion', {
        orderId, reason: 'Outro motivo', description: 'Contestacao administrativa de teste.'
      });
    }
    const dispute = await sql(`select id from payment_disputes where order_id = '${orderId}';`);
    const before = Number(await sql(`select balance_cents from wallets where user_id = '${fixture.professional}';`));
    const resolve = async (actorId, resolution, role = 'service_role') => JSON.parse(await sql(`set role ${role};
      select public.resolve_wallet_dispute_internal('${actorId}', '${dispute}', ${quote(resolution)}, 'Synthetic audit reason');`));
    await assert.rejects(resolve(fixture.client, decision), /DOKE_FINANCIAL_ROLE_REQUIRED/);
    await assert.rejects(resolve(inactive, decision), /DOKE_FINANCIAL_ROLE_REQUIRED/);
    await assert.rejects(resolve(actor, decision, 'authenticated'), /permission denied/);
    if (scenario === 'rollback') {
      const additionalPayment = randomUUID();
      await sql(`insert into payments(id, order_id, client_id, professional_id, status, escrow_status, charged_amount_cents)
        values ('${additionalPayment}', '${orderId}', '${fixture.client}', '${fixture.professional}', 'held', 'held', 500);`);
      await assert.rejects(resolve(actor, decision), /DOKE_DISPUTE_ORDER_HAS_OTHER_PENDING_FUNDS/);
      await sql(`delete from payments where id = '${additionalPayment}';`);
      await sql(`alter table orders add constraint fixture_order_projection_failure
        check (id <> '${orderId}' or status <> 'completed');`);
      await assert.rejects(resolve(actor, decision), /fixture_order_projection_failure/);
      assert.equal(await sql(`select concat_ws('|', o.status, d.status, p.status, t.status, r.status, w.pending_cents, w.balance_cents,
        (select count(*) from admin_audit_events where entity_id = d.id),
        (select count(*) from dispute_events where dispute_id = d.id and event_type = 'released'))
        from orders o join payment_disputes d on d.order_id = o.id join payments p on p.id = d.payment_id
        join transactions t on t.id = d.transaction_id join wallet_receivables r on r.transaction_id = t.id
        join wallets w on w.user_id = d.professional_id where o.id = '${orderId}';`),
      ['disputed', 'open', 'held', 'held', 'blocked', 900, before, 0, 0].join('|'));
      await sql('alter table orders drop constraint fixture_order_projection_failure;');
    }
    if (scenario === 'historical') {
      await sql(`select private.settle_wallet_dispute('${actor}', '${dispute}', 'release', 'Historic fixture');`);
    }
    const decisions = await Promise.all([resolve(actor, decision), resolve(actor, decision)]);
    assert.deepEqual(decisions.map(result => result.updated).sort(), [false, scenario !== 'historical']);
    assert.equal((await resolve(actor, opposite)).updated, false);
    const outcome = await sql(`select concat_ws('|', d.status, p.status, r.status, w.pending_cents, w.balance_cents,
      (select count(*) from admin_audit_events where entity_id = d.id),
      (select count(*) from dispute_events where dispute_id = d.id and event_type = d.status), o.status,
      o.metadata ->> 'paymentStatus', o.metadata ->> 'completionBlockedByDispute',
      (select count(*) from private.order_domain_events where order_id = o.id and event_type = 'order.' || o.status and actor_id = '${actor}'),
      (select metadata ->> 'orderStatus' from conversations where order_id = o.id))
      from payment_disputes d join payments p on p.id = d.payment_id
      join wallet_receivables r on r.transaction_id = d.transaction_id
      join wallets w on w.user_id = d.professional_id join orders o on o.id = d.order_id where d.id = '${dispute}';`);
    const finalOrder = decision === 'refund' ? 'cancelled' : 'completed';
    assert.equal(outcome, [status, status, receipt, 0, before + credit, 1, 1, finalOrder, status, false, 1, finalOrder].join('|'));
  }
}

async function testPaymentAuthorities(sql, migration, readDefinition, fixture) {
  const security = readFileSync(path.join(__dirname, '../../supabase/migrations/004_mvp_backend_security_foundation.sql'), 'utf8');
  for (const table of ['api_idempotency_keys', 'admin_audit_events']) {
    const index = security.indexOf('create table if not exists public.' + table + ' (');
    assert.ok(index >= 0);
    await sql(security.slice(index, security.indexOf('\n);', index) + 3));
  }
  await sql(`
    alter role service_role bypassrls;
    alter table api_idempotency_keys enable row level security;
    grant select, insert, update on api_idempotency_keys to service_role;
    create table fixture_payment_effects (event_id text not null, state text not null);
    alter table payment_disputes add column external_id text;
    alter table transactions add column type text, add column amount_cents bigint, add column completed_at timestamptz;
    alter table payments add column refunded_at timestamptz;
  `);
  await sql(readDefinition('107_financial_rpc_authority.sql', 'private.require_active_financial_actor'));
  await sql(readDefinition('108_financial_operator_authority.sql', 'public.resolve_wallet_dispute_internal'));
  await sql(`revoke all on function public.resolve_wallet_dispute_internal(uuid,text,text,text) from public, anon, authenticated;
    grant execute on function public.resolve_wallet_dispute_internal(uuid,text,text,text) to service_role;`);
  await migration('20261215234500_admin_dispute_order_projection.sql');
  assert.equal(await sql(`select has_function_privilege('service_role',
    'private.settle_wallet_dispute(uuid,text,text,text)', 'execute');`), 'f');
  for (const name of ['cases_audit', 'leases', 'alert_outbox', 'metric_rollups'].map((suffix, i) =>
    '20260803190' + i + '00_pay_a08_reconciliation_' + suffix + '.sql')) await migration(name);
  await testWebhook(sql);
  await testReconciliation(sql);
  await testAdministrativeDecision(sql, fixture);
  console.log('PostgreSQL: webhook replay, reconciliation, atomic administrative settlement, rollback, historical recovery and single terminal order event passed.');
}

module.exports = { testPaymentAuthorities };
