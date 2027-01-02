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
// Completa o que está sendo escrito pelo começo das palavras, e o que a pessoa já procurou vem primeiro.
assert.deepEqual(Array.from(suggest('ped'), (item) => item.value), ['pedreiro']);
assert.deepEqual(Array.from(suggest('chave'), (item) => item.value), ['chaveiro']);
const saved = {};
const other = { localStorage: { getItem: (key) => saved[key] || null, setItem: (key, value) => { saved[key] = value; } } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'assets/js/pages/search-data.js'), 'utf8'), { window: other });
other.DokeSearchData.addSearchHistory('pintor de portão');
assert.deepEqual(Array.from(other.DokeSearchData.getSuggestionMatches('pin'), (item) => `${item.type || 'service'}:${item.value}`), ['history:pintor de portão', 'service:pintor']);
// Os títulos publicados também completam o que se escreve, depois dos nomes de serviço.
const published = { localStorage: {}, Doke: { services: { search: { queryPage: async () => ({ items: [{ title: 'Pintura de apartamento' }, { title: 'Troca de chuveiro' }] }) } } } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'assets/js/pages/search-data.js'), 'utf8'), { window: published });
published.DokeSearchData.loadTitles(() => {
  const found = (query) => Array.from(published.DokeSearchData.getSuggestionMatches(query), (item) => item.value);
  assert.deepEqual(found('pin'), ['pintor', 'Pintura de apartamento']);
  assert.deepEqual(found('chuve'), ['Troca de chuveiro']);
  console.log('PASS search suggestions');
});
