'use strict';
// Recarregar a carteira não pode acumular cópias, inclusive dos registros de outras pessoas (admin).
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '..', 'assets/js/repositories/finance-repository.js'), 'utf8').replace(/\r\n/g, '\n');
const start = source.indexOf('  function replaceProjection(');
assert.ok(start >= 0, 'replaceProjection ausente');
const replaceProjection = new Function(source.slice(start, source.indexOf('\n  }\n', start) + 4) + '\nreturn replaceProjection;')();

const own = item => item.userId === 'eu';
const remote = [{ id: 'a', userId: 'outro' }, { id: 'b', userId: 'eu' }];
let items = [{ id: 'a', userId: 'outro' }, { id: 'a', userId: 'outro' }, { id: 'antigo', userId: 'eu' }, { id: 'local', userId: 'terceiro' }];
for (let load = 0; load < 3; load += 1) items = replaceProjection(items, remote, own);
assert.deepStrictEqual(items.map(item => item.id), ['local', 'a', 'b']);
console.log('[wallet-projection-duplicates] ok');
