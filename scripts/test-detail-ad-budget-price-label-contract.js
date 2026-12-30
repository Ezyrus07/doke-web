const fs = require('fs');
const path = require('path');
const assert = require('assert');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const window = {};
new Function('window', read('assets/js/core/service-price.js'))(window);

assert.ok(read('assets/js/pages/detalhe-anuncio.js').includes('const priceLabel = window.KontratServicePrice(service);'), 'A página do anúncio usa o preço de todas as telas.');
assert.strictEqual(window.KontratServicePrice({ price: 0 }), 'Sob orçamento', 'Preço zero ainda pode ser exibido como valor monetário.');
for (const priceMode of ['budget', 'quote', 'sob_orcamento', 'sob orçamento']) {
  assert.strictEqual(window.KontratServicePrice({ priceMode, price: 90 }), 'Sob orçamento', 'Modos de preço sob orçamento não estão protegidos.');
}

console.log('Detail ad budget price label contract: OK');
