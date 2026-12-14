const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const calls = [];
let reply;
const window = { setTimeout, clearTimeout, fetch: async (url) => { calls.push(url); return reply; } };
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

  console.log('[test:postal-code-lookup] ok');
})().catch((error) => { console.error(error); process.exit(1); });
