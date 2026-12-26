// A caixa de busca só sugere tipos de serviço: nada de pessoa, vídeo ou endereço inventado.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'assets/js/pages/search-data.js'), 'utf8'), { window, localStorage: {} });
const suggest = (query) => window.DokeSearchData.getSuggestionMatches(query);

assert.deepEqual(Array.from(suggest('pin'), (item) => item.value), ['pintor']);
assert.equal(suggest('carlos').length, 0);
assert.equal(suggest('rua maranhao').length, 0);
assert.ok(['eletrica', 'mud', 'ingles'].every((query) => suggest(query).every((item) => item.badge === 'Serviço')));
assert.equal(suggest('ingles')[0].label, 'Aulas de inglês');
assert.ok(suggest('a').length <= 4);
console.log('PASS search suggestions');
