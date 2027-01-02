'use strict';
// Endereço salvo na conta vale em todo lugar que pede endereço: serviço de CEP e orçamento. Sucesso, erro e sem conta.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const ROW = { user_id: 'u1', recipient: 'Ana', postal_code: '41810000', street: 'Rua A', number: '5', complement: null, district: 'Pituba', city: 'Salvador', state: 'BA' };

function load({ logged = true, row = ROW, error = null, store = {} } = {}) {
  const asked = [];
  const api = {
    auth: { getSession: async () => ({ data: { session: logged ? { user: { id: 'u1' } } : null } }) },
    from: (table) => ({ select: () => ({ eq: async (column, value) => { asked.push([table, column, value]); return { data: row ? [row] : [], error }; } }) })
  };
  const window = {
    DokeSupabase: { getClient: () => api },
    Doke: { session: { getCurrentUser: () => (logged ? { id: 'u1' } : null) } },
    localStorage: { getItem: (key) => store[key] ?? null, setItem: (key, value) => { store[key] = value; } },
    setTimeout, clearTimeout
  };
  const context = { window, console };
  vm.createContext(context);
  vm.runInContext(read('assets/js/services/postal-code-service.js'), context);
  vm.runInContext(read('assets/js/patterns/budget-address.js'), context);
  return { window, asked, service: window.Doke.services.postalCode };
}

const prefill = async (world, chosen = null) => {
  let saved = null;
  await world.window.KontratBudgetAddress.prefillLocation({ read: () => saved, save: (value) => { saved = value; }, readStored: () => chosen });
  return saved && JSON.parse(JSON.stringify(saved));
};
const plain = (value) => JSON.parse(JSON.stringify(value));

(async () => {
  let world = load();
  assert.deepEqual(plain(await world.service.loadSavedAddress()), { postalCode: '41810000', street: 'Rua A', number: '5', complement: '', district: 'Pituba', city: 'Salvador', state: 'BA' });
  assert.deepEqual(world.asked[0], ['delivery_addresses', 'user_id', 'u1'], 'só o endereço da própria conta');
  assert.equal((await prefill(load())).rua, 'Rua A', 'o orçamento usa o endereço da conta mesmo em aparelho novo');

  const chosen = { bairro: 'Barra', cidade: 'Salvador', uf: 'BA' };
  assert.deepEqual(await prefill(load({ store: { 'doke.address-owner.v1': 'u1' } }), chosen), chosen, 'o endereço que a pessoa escolheu no topo continua valendo');
  assert.equal((await prefill(load({ store: { 'doke.address-owner.v1': 'outra' } }), chosen)).bairro, 'Pituba', 'endereço local de outra conta não é usado');

  for (const world of [load({ error: { message: 'fora do ar' } }), load({ row: null })]) {
    const found = await world.service.loadSavedAddress();
    assert.equal(found.city, '', 'sem endereço na conta, segue o que o aparelho sabe');
    assert.equal(await prefill(load({ row: null })), null);
  }
  world = load({ logged: false });
  assert.equal(await world.service.accountAddress(), null);
  assert.equal(await prefill(world), null);
  assert.equal(world.asked.length, 0, 'sem conta nada é consultado');

  // Cada tela que pede endereço passa pelo mesmo caminho.
  for (const file of ['assets/js/pages/service-form-experience.js', 'assets/js/pages/tornar-profissional.js', 'assets/js/pages/verificacao-profissional.js', 'assets/js/pages/vender-produto.js', 'assets/js/pages/home.js']) {
    assert.match(read(file), /(loadSaved|account)Address(\?\.)?\(\)/, file + ' não usa o endereço salvo');
  }
  assert.match(read('vender-produto.html'), /postal-code-service\.js/);
  console.log('PASS endereço salvo reaproveitado');
})().catch((error) => { console.error(error); process.exit(1); });
