'use strict';
// Perfil: o nome embaixo do @ tem limite de letras e para em palavra inteira, para não quebrar a linha.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (file) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');

const sandbox = { window: {}, document: {} };
vm.runInNewContext(read('assets/js/pages/profile/profile-presentation.js'), sandbox);
const { shortName } = sandbox.window.Doke.profilePresentation;

assert.equal(shortName('Gabriel Antônio Martins Marques de Araújo'), 'Gabriel Antônio Martins');
assert.equal(shortName('Maria da Silva'), 'Maria da Silva');
assert.equal(shortName('Pedro Henrique Albuquerque da Costa'), 'Pedro Henrique Albuquerque', 'não termina em "da"');
assert.equal(shortName('Abcdefghijklmnopqrstuvwxyzabcdefgh'), 'Abcdefghijklmnopqrstuvwxyza…', 'uma palavra só é cortada com reticências');
assert.equal(shortName(''), '');

for (const file of ['client-profile-experience', 'owner-profile-experience', 'professional-profile-experience', 'profile-experience']) {
  assert.match(read('assets/js/pages/' + file + '.js'), /username \? (window\.)?Doke\.profilePresentation\.shortName\(name\) : ''/, file + ' usa o nome curto');
}
console.log('PASS profile short name');
