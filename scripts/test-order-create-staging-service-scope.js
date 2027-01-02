'use strict';
const assert = require('node:assert/strict');
const { createStagingApiRuntime } = require('../backend/runtime/staging/staging-api-runtime');
const { listRoutes } = require('../backend/shared/http/route-registry');

const base = {
  DOKE_ENVIRONMENT: 'staging',
  VERCEL_ENV: 'preview',
  VERCEL_GIT_COMMIT_REF: 'codex/kontrat-integration-001-experimental-local',
  DOKE_ENABLE_STAGING_API: '1',
  DOKE_ENABLE_SERVICE_ROLE: '0',
  SUPABASE_URL: 'https://test.invalid',
  SUPABASE_ANON_KEY: 'anon-test',
  SUPABASE_SECRET_KEY: 'service-test'
};
const route = listRoutes().find(item => item.name === 'orders.create');
const client = { id: 'test-actor', role: 'client', authenticated: true, status: 'active' };

function runtime(overrides = {}) {
  const keys = [];
  const api = createStagingApiRuntime({
    env: { ...base, ...overrides },
    createClient(url, key) { keys.push(key); return { key }; }
  });
  return { api, keys };
}
for (const overrides of [
  {},
  { DOKE_ENABLE_ORDER_CREATE_SERVICE_ROLE: '1', VERCEL_ENV: 'production' },
  { DOKE_ENABLE_ORDER_CREATE_SERVICE_ROLE: '1', VERCEL_GIT_COMMIT_REF: 'other' },
  { DOKE_ENABLE_ORDER_CREATE_SERVICE_ROLE: '1', DOKE_ENVIRONMENT: 'production' },
  { DOKE_ENABLE_ORDER_CREATE_SERVICE_ROLE: '1', SUPABASE_SECRET_KEY: '' }
]) {
  const { api, keys } = runtime(overrides);
  assert.equal(api.createServiceSupabaseClient(route, client), null);
  assert.deepEqual(keys, []);
}
const { api, keys } = runtime({ DOKE_ENABLE_ORDER_CREATE_SERVICE_ROLE: '1' });
assert.equal(api.config.hasServiceClientConfig, false);
for (const other of listRoutes().filter(item => item.name !== route.name)) {
  assert.equal(api.createServiceSupabaseClient(other, client), null);
}
for (const actor of [undefined, { ...client, authenticated: false }, { ...client, status: 'suspended' }, { ...client, role: 'support' }]) {
  assert.equal(api.createServiceSupabaseClient(route, actor), null);
}
assert.deepEqual(keys, []);
assert.equal(api.createServiceSupabaseClient(route, client).key, 'service-test');
assert.deepEqual(keys, ['service-test']);
assert.equal(api.createServiceSupabaseClient(route, { ...client, role: 'professional' }).key, 'service-test');
assert.deepEqual([...route.allowedRoles], ['client', 'professional']);

const decisions = ['orders.accept', 'orders.quote'].map(name => listRoutes().find(item => item.name === name));
const professional = { ...client, role: 'professional' };
const flag = { DOKE_ENABLE_ORDER_DECISION_SERVICE_ROLE: '1' };
for (const overrides of [
  {},
  { ...flag, VERCEL_ENV: 'production' },
  { ...flag, VERCEL_GIT_COMMIT_REF: 'other' },
  { ...flag, DOKE_ENVIRONMENT: 'production' },
  { ...flag, SUPABASE_SECRET_KEY: '' }
]) {
  const disabled = runtime(overrides);
  for (const decision of decisions) assert.equal(disabled.api.createServiceSupabaseClient(decision, professional), null);
  assert.deepEqual(disabled.keys, []);
}
const enabled = runtime(flag);
assert.equal(enabled.api.config.hasServiceClientConfig, false);
for (const other of listRoutes().filter(item => !decisions.includes(item) && !['orders.decline', 'orders.removeFromList', 'orders.approveProposal'].includes(item.name))) {
  for (const actor of [client, professional]) assert.equal(enabled.api.createServiceSupabaseClient(other, actor), null);
}
for (const decision of decisions) {
  for (const actor of [undefined, client, { ...professional, authenticated: false }, { ...professional, status: 'suspended' }]) {
    assert.equal(enabled.api.createServiceSupabaseClient(decision, actor), null);
  }
  assert.equal(enabled.api.createServiceSupabaseClient(decision, professional).key, 'service-test');
}

const decline = listRoutes().find(item => item.name === 'orders.decline');
for (const actor of [client, professional]) assert.equal(enabled.api.createServiceSupabaseClient(decline, actor).key, 'service-test');
assert.equal(enabled.api.createServiceSupabaseClient(decline, { ...client, status: 'suspended' }), null);
const approve = listRoutes().find(item => item.name === 'orders.approveProposal');
assert.equal(enabled.api.createServiceSupabaseClient(approve, client).key, 'service-test');
assert.equal(enabled.api.createServiceSupabaseClient(approve, professional), null);

const messaging = ['conversations.createForOrder', 'messages.send', 'messages.markRead']
  .map(name => listRoutes().find(item => item.name === name));
const messagingFlag = { DOKE_ENABLE_MESSAGING_SERVICE_ROLE: '1' };
for (const overrides of [
  {},
  { ...messagingFlag, VERCEL_ENV: 'production' },
  { ...messagingFlag, VERCEL_GIT_COMMIT_REF: 'other' },
  { ...messagingFlag, DOKE_ENVIRONMENT: 'production' },
  { ...messagingFlag, SUPABASE_SECRET_KEY: '' }
]) {
  const disabled = runtime(overrides);
  for (const item of messaging) assert.equal(disabled.api.createServiceSupabaseClient(item, client), null);
  assert.deepEqual(disabled.keys, []);
}
const talking = runtime(messagingFlag);
assert.equal(talking.api.config.hasServiceClientConfig, false);
for (const other of listRoutes().filter(item => !messaging.includes(item))) {
  for (const actor of [client, professional]) assert.equal(talking.api.createServiceSupabaseClient(other, actor), null);
}
for (const item of messaging) {
  for (const actor of [undefined, { ...client, authenticated: false }, { ...client, status: 'suspended' }, { ...client, role: 'admin' }]) {
    assert.equal(talking.api.createServiceSupabaseClient(item, actor), null);
  }
  for (const actor of [client, professional]) assert.equal(talking.api.createServiceSupabaseClient(item, actor).key, 'service-test');
}
console.log('Staging order-create, order-decision and messaging service scopes passed.');

const disputeFlag = { DOKE_ENABLE_DISPUTE_SERVICE_ROLE: '1' };
const operator = { ...client, role: 'admin' };
for (const route of listRoutes()) {
  for (const actor of [client, professional, operator, { ...operator, role: 'support' }, { ...operator, status: 'suspended' }]) {
    const eligible = actor.status === 'active' && (
      (route.name === 'disputes.open' && actor.role === 'client') ||
      (route.name === 'disputes.respond' && actor.role === 'professional') ||
      (actor.role === 'admin' && ['disputes.release', 'disputes.refund'].includes(route.name)) ||
      (['support', 'admin'].includes(actor.role) &&
        ['disputes.list', 'wallet.transactions', 'auditEvents.list'].includes(route.name))
    );
    assert.equal(Boolean(runtime(disputeFlag).api.createServiceSupabaseClient(route, actor)), eligible, route.name + ':' + actor.role);
  }
}
const refund = listRoutes().find(item => item.name === 'disputes.refund');
for (const overrides of [{}, { ...disputeFlag, VERCEL_ENV: 'production' }, { ...disputeFlag, VERCEL_GIT_COMMIT_REF: 'other' }]) {
  assert.equal(runtime(overrides).api.createServiceSupabaseClient(refund, operator), null);
}
const conflicting = runtime({ ...disputeFlag, DOKE_ENABLE_SERVICE_ROLE: '1' }).api;
assert.equal(conflicting.config.enableServiceRole, false);
assert.equal(conflicting.config.hasServiceClientConfig, false);
assert.equal(conflicting.createServiceSupabaseClient(refund, { ...operator, role: 'support' }), null);
assert.equal(conflicting.createServiceSupabaseClient(refund, operator).key, 'service-test');
assert.equal(conflicting.createServiceSupabaseClient(listRoutes().find(item => item.name === 'withdrawals.approve'), operator), null);
