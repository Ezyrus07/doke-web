'use strict';
// A carteira precisa manter o ID (UUID) da conta real; só IDs de demonstração viram o profissional demo.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const REAL = '640ce25e-7fad-475f-bd84-844a0419ed50';
const OTHER = '11111111-1111-4111-8111-111111111111';
const store = new Map();
let currentUser = { id: REAL, role: 'professional' };
const window = {
  localStorage: {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key)
  },
  Doke: { session: { getCurrentUser: () => currentUser } }
};
window.window = window;
vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, '..', 'assets/js/repositories/wallet-repository.js'), 'utf8'),
  { window, localStorage: window.localStorage, console }
);
const wallet = window.Doke.repositories.wallet;

const held = wallet.normalizeTransaction({ professionalId: REAL, status: 'held', grossAmount: 380, feeAmount: 19, netAmount: 361, amount: 361 });
assert.strictEqual(held.professionalId, REAL, 'O ID da conta real não pode ser trocado.');
assert.strictEqual(wallet.normalizeTransaction({ professionalId: 'provider_1' }).professionalId, 'user_profissional_demo');

wallet.writeWallet({ transactions: [held] });
assert.strictEqual(wallet.getSummary({ currentUser: true }).pending, 361, 'O valor retido deve aparecer em garantia.');
currentUser = { id: OTHER, role: 'professional' };
assert.strictEqual(wallet.getSummary({ currentUser: true }).pending, 0, 'Outra conta não pode ver o valor.');

const service = fs.readFileSync(path.join(__dirname, '..', 'assets/js/services/wallet-service.js'), 'utf8');
assert(service.includes('UUID_PATTERN.test(id)'), 'O serviço da carteira deve reconhecer a conta real.');
console.log('Wallet real account owner: OK');
