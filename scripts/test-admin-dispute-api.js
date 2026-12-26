'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const wallet = require('../backend/modules/wallet/wallet-service');

const source = fs.readFileSync('assets/js/services/wallet-service.js', 'utf8');
const start = source.indexOf('  function normalizeArrayPayload(');
const end = source.indexOf('\n  function normalizeTransactionFromProvider', start);
const normalizeArrayPayload = new Function('clone', source.slice(start, end) + '\nreturn normalizeArrayPayload;')(value => structuredClone(value));

test('admin receives disputes from the actual API envelope', () => {
  const cases = [{ id: 'new', status: 'open' }, { id: 'answered', status: 'responded' }];
  assert.equal(normalizeArrayPayload({ ok: true, data: { disputes: cases } }, ['disputes']).length, 2);
  assert.equal(normalizeArrayPayload({ disputes: cases }, ['disputes']).length, 2);
});

test('the admin resolves through the atomic financial command with a reason', async () => {
  const calls = [];
  const context = {
    body: { reason: 'Evidências conferidas' },
    serviceSupabase: {
      from() { throw new Error('Independent writes would bypass the financial command'); },
      async rpc(name, args) {
        calls.push({ name, args });
        return { data: { dispute: { id: 'dispute-1', status: 'refunded' } } };
      }
    }
  };
  const result = await wallet.refundDispute(context, { id: 'admin-1', role: 'admin' }, 'dispute-1', 'retry-1');
  assert.equal(result.status, 'refunded');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'resolve_wallet_dispute_internal');
  assert.equal(calls[0].args.p_reason, 'Evidências conferidas');
  await assert.rejects(wallet.refundDispute({ ...context, body: {} }, { id: 'admin-1', role: 'admin' }, 'dispute-1'), /justificativa/);
  for (const role of ['client', 'professional', 'support']) {
    for (const decide of [wallet.refundDispute, wallet.releaseDispute]) {
      await assert.rejects(decide(context, { id: role + '-1', role }, 'dispute-1'), { status: 403 });
    }
  }
  assert.equal(calls.length, 1);
});

test('support can access the panel and audit without gaining financial decision authority', () => {
  const window = {};
  vm.runInNewContext(fs.readFileSync('assets/js/core/permissions.js', 'utf8'), { window });
  const permissions = window.Doke.permissions;
  const support = { id: 'support-1', role: 'support' };
  const admin = { id: 'admin-1', role: 'admin' };
  assert.equal(permissions.canAccessAdmin(support), true);
  assert.equal(permissions.canResolveDispute(support), false);
  assert.equal(permissions.assertAdminAction('view_audit_events', {}, support), true);
  assert.throws(() => permissions.assertAdminAction('resolve_dispute', {}, support));
  assert.equal(permissions.canResolveDispute(admin), true);
});

test('a client opens a dispute through the payment-validated command', async () => {
  const orderId = '11111111-1111-4111-8111-111111111111';
  const transactionId = '22222222-2222-4222-8222-222222222222';
  const paymentId = '33333333-3333-4333-8333-333333333333';
  const rows = {
    orders: { id: orderId, client_id: 'client-1', professional_id: 'pro-1' },
    transactions: { id: transactionId, order_id: orderId, payment_id: paymentId, status: 'held' },
    payments: { id: paymentId, order_id: orderId, client_id: 'client-1', status: 'held', escrow_status: 'held' }
  };
  const calls = [];
  const reader = {
    from(table) {
      assert.ok(rows[table]);
      return {
        select() { return this; },
        eq() { return this; },
        order() { return this; },
        limit() { return this; },
        async maybeSingle() { return { data: rows[table] }; }
      };
    }
  };
  const authority = {
    ...reader,
    async rpc(name, args) {
      calls.push({ name, args });
      return { data: { dispute: { id: 'dispute-1', status: 'open' } } };
    }
  };
  const context = {
    body: { orderId, transactionId, reason: 'Serviço não realizado' },
    supabase: reader,
    serviceSupabase: authority
  };
  const result = await wallet.openDispute(context, { id: 'client-1', role: 'client' }, 'retry-1');
  assert.equal(result.status, 'open');
  assert.equal(calls[0].name, 'execute_self_service_operation_internal');
  assert.equal(calls[0].args.p_operation, 'open_wallet_dispute');
  assert.equal(calls[0].args.p_payload.p_payment_external_id, paymentId);
  await wallet.openDispute({ ...context, body: { orderId, reason: 'Teste' } }, { id: 'client-1', role: 'client' });
  rows.payments.escrow_status = 'released';
  await assert.rejects(wallet.openDispute(context, { id: 'client-1', role: 'client' }), /confirmado e retido/);
  assert.equal(calls.length, 2);
});

test('the professional response uses the field sent by the wallet service', async () => {
  const result = await wallet.respondDispute({
    body: { responseText: 'Enviei as fotos do serviço.' },
    serviceSupabase: {
      async rpc(name, args) {
        assert.equal(name, 'execute_self_service_operation_internal');
        assert.equal(args.p_operation, 'respond_wallet_dispute');
        assert.equal(args.p_payload.p_response, 'Enviei as fotos do serviço.');
        return { data: { dispute: { id: 'dispute-1', status: 'under_review' } } };
      }
    }
  }, { id: 'pro-1', role: 'professional' }, 'dispute-1');
  assert.equal(result.status, 'under_review');
});

test('the wallet reads actual balances and sends keys for dispute mutations', async () => {
  const actor = { id: 'professional-1', role: 'professional' };
  const calls = [];
  const window = {
    crypto: require('node:crypto').webcrypto,
    Doke: {
      session: { getCurrentUser: () => actor },
      permissions: { assertAdminAction() { assert.equal(actor.role, 'admin'); } },
      repositoryBoundary: {
        getDataProviderStatus: () => ({ activeProvider: 'api', apiReady: true }),
        list: async () => ({
          ok: true,
          data: { wallet: { availableBalance: 118.75, pendingBalance: 0, transactions: [] } }
        }),
        async action(resource, action, payload) {
          calls.push({ resource, action, payload });
          return { data: { status: 'under_review' } };
        }
      }
    }
  };
  vm.runInNewContext(source, { window });
  const service = window.Doke.services.wallet;
  assert.equal((await service.getWallet({ currentUser: true })).availableBalance, 118.75);
  await service.respondDispute({ disputeId: 'case-1', responseText: 'Resposta de teste' });
  actor.role = 'admin';
  await service.resolveDispute({ disputeId: 'case-1', resolution: 'refund', reason: 'Revisado' });
  await service.resolveDispute({ disputeId: 'case-2', resolution: 'release', reason: 'Revisado' });
  assert.match(calls[0].payload.__requestMeta.idempotencyKey, /^respond-dispute:/);
  assert.equal(calls[1].payload.__requestMeta.idempotencyKey, 'refund-dispute:case-1');
  assert.equal(calls[2].payload.__requestMeta.idempotencyKey, 'release-dispute:case-2');
});
