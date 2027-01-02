const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const calls = [];
let reply;
const store = {};
const localStorage = { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } };
const window = { localStorage, setTimeout, clearTimeout, fetch: async (url) => { calls.push(url); return reply; } };
vm.runInNewContext(fs.readFileSync('assets/js/services/postal-code-service.js', 'utf8'), { window, AbortController });
const { lookup } = window.Doke.services.postalCode;

(async () => {
  reply = { ok: true, json: async () => ({ logradouro: 'Rua A', bairro: 'Centro', localidade: 'Salvador', uf: 'BA' }) };
  assert.strictEqual(JSON.stringify(await lookup('40000-000')), JSON.stringify({ street: 'Rua A', neighborhood: 'Centro', city: 'Salvador', state: 'BA' }));
  assert.deepStrictEqual(calls, ['https://viacep.com.br/ws/40000000/json/']);

  await assert.rejects(lookup('123'), /8 números/);
  assert.strictEqual(calls.length, 1, 'CEP incompleto não pode ser enviado.');

  reply = { ok: true, json: async () => ({ erro: true }) };
  await assert.rejects(lookup('99999999'), /não encontrado/);
  reply = { ok: false };
  await assert.rejects(lookup('99999999'), /consultar o CEP/);

  const { savedAddress, rememberCep } = window.Doke.services.postalCode;
  assert.strictEqual(savedAddress().city, '', 'Sem endereço salvo, nada é preenchido.');
  store['doke.profileLocation'] = 'Salvador, BA';
  rememberCep('123');
  rememberCep('40000-000');
  assert.strictEqual(JSON.stringify(savedAddress()), JSON.stringify({ postalCode: '40000000', city: 'Salvador', state: 'BA' }));
  store['doke.defaultServiceLocation'] = JSON.stringify({ rua: 'Rua B', numero: '10', cidade: 'Recife', uf: 'PE' });
  assert.strictEqual(savedAddress().city, 'Recife');
  assert.strictEqual(savedAddress().postalCode, '', 'O CEP de outro endereço não pode ser misturado.');

  console.log('[test:postal-code-lookup] ok');
})().catch((error) => { console.error(error); process.exit(1); });
