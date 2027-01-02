'use strict';
// A mesma sessão regravada não avisa de novo; mudança, saída e nova entrada avisam.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const store = new Map();
const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } };
const window = { Doke: {}, localStorage, addEventListener() {}, dispatchEvent() {} };
window.window = window;
const document = { documentElement: { dataset: {} }, dispatchEvent() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
console.warn = () => {};
vm.runInNewContext(fs.readFileSync('assets/js/core/session.js', 'utf8'), { window, document, CustomEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } }, console, setTimeout });

const session = window.Doke.session;
const seen = [];
session.subscribe((value) => seen.push(value?.user?.name ?? null));
const user = { id: 'u1', name: 'Ana', role: 'client' };
session.setCurrentUser(user, { provider: 'supabase' });
session.setCurrentUser(user, { provider: 'supabase' });
assert.deepEqual(seen, ['Ana'], 'a mesma sessão avisa uma vez');
session.setCurrentUser({ ...user, name: 'Ana Lima' }, { provider: 'supabase' });
session.clear();
session.clear();
session.setCurrentUser(user, { provider: 'supabase' });
assert.deepEqual(seen, ['Ana', 'Ana Lima', null, 'Ana']);
console.log('PASS session-notify-once');
