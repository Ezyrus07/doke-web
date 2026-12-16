'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'assets/js/pages/profile-experience.js'), 'utf8');

// Abre perfil.html com um usuário e um endereço; devolve para onde a página manda.
function visit(user, search) {
  let target = '';
  const location = { search, hash: '', replace: url => { target = url; } };
  const Doke = { session: { getCurrentUser: () => user }, profileExperienceCore: { createSurface: () => ({ init: async () => ({}), query: async () => ({}) }) } };
  const window = { Doke, location };
  vm.runInNewContext(source, { window, location, URLSearchParams, document: { querySelector: () => ({ dataset: {} }) } });
  return target;
}

const owner = { id: 'u1', role: 'professional' };
assert.strictEqual(visit(owner, ''), 'perfil-profissional.html');
assert.strictEqual(visit(owner, '?id=u1'), 'perfil-profissional.html');
assert.strictEqual(visit({ id: 'u1', role: 'client' }, '?id=u1'), 'meu-perfil.html');
assert.strictEqual(visit(owner, '?id=u2'), '', 'perfil de outra pessoa continua público');
assert.strictEqual(visit(null, '?id=u1'), '', 'visitante sem login vê o perfil público');
console.log('[own-profile-view] ok');
