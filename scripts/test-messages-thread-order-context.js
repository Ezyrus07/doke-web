'use strict';
// A conversa remota mostra status, valor, título, local e @usuário reais; sem perfis ainda abre; sem sessão não lê.
const fs = require('fs'), vm = require('vm'), assert = require('node:assert/strict');
const CLIENT = '11111111-1111-4111-8111-111111111111', PRO = '22222222-2222-4222-8222-222222222222';
const ORDER = '33333333-3333-4333-8333-333333333333';

function load({ viewer = PRO, profilesFail = false, signedOut = false } = {}) {
  const row = { id: '44444444-4444-4444-8444-444444444444', order_id: ORDER, client_id: CLIENT, professional_id: PRO, metadata: { peerName: 'Cliente Doke', order: { status: 'pending' } },
    linked_order: { id: ORDER, external_id: 'ped-1', title: 'Limpeza Residencial', city: 'Salvador', state: 'BA', status: 'completed', budgets: [{ amount_cents: 28000, status: 'accepted', created_at: '2026-12-12' }] } };
  const data = { conversations: [row], messages: [], user_profiles: [{ user_id: CLIENT, username: 'ana' }, { user_id: PRO, username: 'bruno' }] };
  const query = (table) => {
    const q = { select: () => q, order: () => q, in: () => q, then: (ok, fail) => Promise.resolve(
      table === 'user_profiles' && profilesFail ? { error: new Error('perfis fora do ar') } : { data: data[table] }).then(ok, fail) };
    return q;
  };
  const user = { id: viewer };
  const client = { from: query, auth: { getSession: async () => ({ data: { session: signedOut ? null : { user } } }) } };
  const sandbox = { console: { warn() {}, log() {} }, setTimeout, clearTimeout,
    document: { documentElement: { setAttribute() {} }, addEventListener() {}, dispatchEvent() {} }, CustomEvent: function () {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    DOKE_SUPABASE_CONFIG: { enabled: true, url: 'https://exemplo.test', anonKey: 'teste' }, supabase: { createClient: () => client },
    Doke: { repositories: { orders: { normalize: (o) => ({ status: o.status, statusLabel: 'Concluído' }) } }, services: {}, session: { getCurrentUser: () => user } }, DokeSupabase: { getClient: () => client }, addEventListener() {} };
  sandbox.window = sandbox;
  vm.runInNewContext(fs.readFileSync('assets/js/repositories/messages-repository.js', 'utf8'), sandbox);
  return sandbox.Doke.repositories.messages;
}

(async () => {
  const [asPro] = await load().list();
  assert.equal(asPro.order.title, 'Limpeza Residencial');
  assert.equal(asPro.order.location, 'Salvador, BA');
  assert.equal(asPro.order.clientName, '@ana');
  assert.equal(asPro.name, '@ana');
  assert.equal(asPro.order.status, 'completed');
  assert.equal(asPro.order.statusLabel, 'Concluído');
  assert.equal(asPro.order.budget.replace(/\s/g, ' '), 'R$ 280,00');
  assert.equal(asPro.peerInitials, 'A');
  const [asClient] = await load({ viewer: CLIENT }).list();
  assert.equal(asClient.name, '@bruno');
  const [withoutProfiles] = await load({ profilesFail: true }).list();
  assert.equal(withoutProfiles.order.title, 'Limpeza Residencial');
  await assert.rejects(load({ signedOut: true }).list());
  console.log('Messages thread order context: PASS');
})().catch((error) => { console.error(error); process.exitCode = 1; });
