'use strict';
// Abrir a conversa ou o pedido lê só os avisos daquele contexto, e nunca os de tudo.
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const calls = [];
const builder = () => {
  const filters = [];
  const query = {
    update: () => { calls.push(filters); return query; },
    is: (c) => { filters.push(['is', c]); return query; },
    eq: (c, v) => { filters.push(['eq', c, v]); return query; },
    neq: (c, v) => { filters.push(['neq', c, v]); return query; },
    then: (ok, no) => Promise.resolve({ data: [] }).then(ok, no)
  };
  return query;
};
const user = { id: '11111111-1111-4111-8111-111111111111' };
const client = { from: builder, auth: { getUser: async () => ({ data: { user } }), getSession: async () => ({ data: { session: { user } } }) } };
const store = new Map();
const sandbox = { DOKE_SUPABASE_CONFIG: { enabled: true, url: 'http://x', anonKey: 'k' }, supabase: { createClient: () => client }, console, Date, Math, Promise, Object, Array, String, Number, Boolean, RegExp, JSON, Map, Set, Intl, setTimeout, clearTimeout,
  localStorage: { getItem: (k) => store.get(k) || null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
  document: { addEventListener() {}, documentElement: { setAttribute() {} } }, addEventListener() {}, dispatchEvent() {},
  CustomEvent: function CustomEvent() {}, DokeSupabase: { getClient: () => client, isConfigured: () => true },
  Doke: { session: { getCurrentUser: () => user } } };
sandbox.window = sandbox;
vm.runInNewContext(fs.readFileSync('assets/js/repositories/notifications-repository.js', 'utf8'), sandbox);
const repository = sandbox.Doke.repositories.notifications;
const id = '22222222-2222-4222-8222-222222222222';
const last = () => JSON.stringify(calls[calls.length - 1]);

(async () => {
  await repository.markAllAsRead({ conversationId: id });
  assert(last().includes(`["eq","conversation_id","${id}"]`), 'conversa: filtra pela conversa');
  await repository.markAllAsRead({ orderId: id });
  assert(last().includes(`["eq","order_id","${id}"]`) && last().includes('["neq","category","messages"]'), 'pedido: não lê mensagens');
  const before = calls.length;
  await repository.markAllAsRead({ orderId: 'order_local_1' });
  assert.strictEqual(calls.length, before, 'id desconhecido não marca tudo');
  console.log('PASS notification-context-read');
  process.exit(0);
})().catch((error) => { console.error(error.message); process.exit(1); });
