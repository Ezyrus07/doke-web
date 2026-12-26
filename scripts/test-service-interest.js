// "Para você": categorias abertas por último vêm primeiro; sem histórico, nada muda.
const assert = require('assert');
const saved = new Map();
globalThis.localStorage = { getItem: (key) => saved.get(key) || null, setItem: (key, value) => saved.set(key, value), removeItem: (key) => saved.delete(key) };
const { record, order, clear } = require('../assets/js/components/service-interest.js');
const list = [{ id: 1, category: 'Pintura' }, { id: 2, category: 'Limpeza' }, { id: 3, category: 'Frete' }, { id: 4, category: 'Limpeza' }];
const ids = () => order(list).map((item) => item.id);

assert.deepStrictEqual(ids(), [1, 2, 3, 4]);
record('Limpeza');
assert.deepStrictEqual(ids(), [2, 4, 1, 3]);
record('Frete');
assert.deepStrictEqual(ids(), [3, 2, 4, 1]);
['a', 'b', 'c'].forEach(record);
assert.deepStrictEqual(ids(), [1, 2, 3, 4]); // só as três últimas contam
saved.set('kontrat.interest.v1', 'não é json');
assert.deepStrictEqual(ids(), [1, 2, 3, 4]);
saved.clear(); record('Frete'); clear();
assert.deepStrictEqual(ids(), [1, 2, 3, 4]);
console.log('PASS service interest');
