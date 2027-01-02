'use strict';
// No menu da conta o @ usuário vem na frente, o nome embaixo, e ninguém inventa um @ a partir do nome.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
assert.ok(/name\.textContent = username \|\| state\.fullName/.test(read('assets/js/core/header-auth-surface-early.js')), 'o @ vem na frente');
assert.ok(!/profile-dropdown__handle/.test(read('assets/js/core/app.js')), 'só um lugar desenha o menu da conta');
console.log('PASS menu da conta com o @ na frente');
