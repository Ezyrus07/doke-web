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
for (const actor of [undefined, { ...client, authenticated: false }, { ...client, status: 'suspended' }, { ...client, role: 'professional' }]) {
  assert.equal(api.createServiceSupabaseClient(route, actor), null);
}
assert.deepEqual(keys, []);
assert.equal(api.createServiceSupabaseClient(route, client).key, 'service-test');
assert.deepEqual(keys, ['service-test']);

const decisions = ['orders.accept', 'orders.decline'].map(name => listRoutes().find(item => item.name === name));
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
for (const other of listRoutes().filter(item => !decisions.includes(item))) {
  for (const actor of [client, professional]) assert.equal(enabled.api.createServiceSupabaseClient(other, actor), null);
}
for (const decision of decisions) {
  for (const actor of [undefined, client, { ...professional, authenticated: false }, { ...professional, status: 'suspended' }]) {
    assert.equal(enabled.api.createServiceSupabaseClient(decision, actor), null);
  }
  assert.equal(enabled.api.createServiceSupabaseClient(decision, professional).key, 'service-test');
}
console.log('Staging order-create and order-decision service scopes passed.');
