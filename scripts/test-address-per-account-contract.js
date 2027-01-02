'use strict';
// Endereço salvo por uma conta não pode aparecer para outra no mesmo navegador.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const data = new Map();
const localStorage = {
  getItem: (key) => (data.has(key) ? data.get(key) : null),
  setItem: (key, value) => data.set(key, String(value)),
  removeItem: (key) => data.delete(key)
};
const element = () => ({ dataset: {}, addEventListener() {} });
const document = { documentElement: element(), head: { append() {} }, scripts: [], querySelector: () => null, querySelectorAll: () => [], createElement: element, dispatchEvent() {}, addEventListener() {} };
const window = { localStorage, location: { href: 'http://local/' }, addEventListener() {}, console: { warn() {}, error() {} } };
window.window = window;
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'assets/js/core/session.js'), 'utf8'), { window, document, console: window.console, URL, CustomEvent: class { constructor(type) { this.type = type; } } });

const session = window.Doke.session;
const KEY = 'doke.defaultServiceLocation';
const login = (id) => session.setCurrentUser({ id, name: id, role: 'client' }, { provider: 'supabase' });

localStorage.setItem(KEY, 'visitante');
login('conta-a-123456');
assert.strictEqual(localStorage.getItem(KEY), null, 'a conta não herda o endereço que já estava no navegador');
localStorage.setItem(KEY, 'rua da conta A');
session.clear();
assert.strictEqual(localStorage.getItem(KEY), 'visitante', 'ao sair, o endereço da conta não fica à vista');
login('conta-b-123456');
assert.strictEqual(localStorage.getItem(KEY), null, 'outra conta não vê o endereço da primeira');
login('conta-a-123456');
assert.strictEqual(localStorage.getItem(KEY), 'rua da conta A', 'a conta recupera o próprio endereço');
localStorage.setItem('doke.profileLocation', 'Salvador, BA');
login('conta-b-123456');
assert.strictEqual(localStorage.getItem('doke.profileLocation'), null, 'a cidade do perfil também é da conta');
const index = fs.readFileSync(path.join(__dirname, '..', 'inicio.html'), 'utf8');
assert(index.includes('<dialog class="doke-system-dialog" data-home-address-modal'), 'o modal de endereço é a janela do sistema');
assert(index.includes('class="doke-system-dialog account-onboarding"'), 'o modal de CEP é a janela do sistema');
console.log('[address-per-account] ok');
