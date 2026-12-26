// "Indicados": um por profissional, só com motivo concreto e só quando a lista é longa o bastante.
const assert = require('assert');
const { pick, reasons } = require('../assets/js/pages/search/results-match.js');
const ad = (providerId, extra) => ({ providerId, serviceId: `s-${providerId}-${Math.random()}`, ...extra });

assert.deepStrictEqual(pick([ad('a', { verified: true })]), []);
assert.deepStrictEqual(pick(undefined), []);
const chosen = pick([ad('a', { verified: true }), ad('a', { verified: true }), ad('b', {}), ad('c', { availableToday: true }), ad('d', { rating: 4.8, reviewsCount: 4 }), ad('e', { verified: true })]);
assert.deepStrictEqual(chosen.map((item) => item.providerId), ['a', 'c', 'd']);
assert.deepStrictEqual(reasons({ rating: 4.8, reviewsCount: 1, availableToday: true, verified: true }), ['★ 4,8 em 1 avaliação', 'Atende hoje']);
assert.deepStrictEqual(pick([ad('a', { verified: true }), ad('b', { rating: 3, reviewsCount: 1, verified: true }), ad('c', { verified: true }), ad('d', {})]).map((item) => item.providerId), ['a', 'c']);
console.log('PASS results match');
