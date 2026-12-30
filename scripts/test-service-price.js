// O mesmo anúncio mostra o mesmo preço em todas as telas, com centavos quando há.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const window = {};
new Function('window', read('assets/js/core/service-price.js'))(window);
const price = window.KontratServicePrice;

// Como o anúncio chega: do formulário, do banco e da busca.
for (const service of [{ priceLabel: '49,90' }, { priceLabel: 'R$ 49,90' }, { priceValue: 49.9 }, { price: 49.9 }, { priceLabel: '49,90', priceValue: 49.9, price: 49.9 }, { price: '49.90' }]) {
  assert.strictEqual(price(service), 'R$ 49,90', JSON.stringify(service));
}
assert.strictEqual(price({ priceValue: 150 }), 'R$ 150');
assert.strictEqual(price({ priceLabel: '150,00' }), 'R$ 150');
assert.strictEqual(price({ priceLabel: '1.200,00' }), 'R$ 1.200');
assert.strictEqual(price({ priceLabel: '1.200' }), 'R$ 1.200');
assert.strictEqual(price({ priceValue: 10000.5 }), 'R$ 10.000,50');
// O número do banco vale mais que o texto guardado antes.
assert.strictEqual(price({ priceLabel: '40,00', priceValue: 49.9 }), 'R$ 49,90');
assert.strictEqual(price({ priceLabel: 'A partir de R$ 100' }), 'A partir de R$ 100', 'texto escrito continua');
for (const service of [null, {}, { priceValue: 0 }, { priceLabel: '' }, { priceMode: 'quote', priceValue: 50 }, { priceType: 'Sob orçamento', priceLabel: '50' }, { priceValue: 'abc' }]) {
  assert.strictEqual(price(service), 'Sob orçamento', JSON.stringify(service));
}

const users = {
  'assets/js/components/public-service-card.js': ['inicio', 'resultados', 'perfil', 'meu-perfil', 'detalhe-anuncio', 'anunciar-servico'],
  'assets/js/pages/detalhe-anuncio.js': ['detalhe-anuncio'],
  'assets/js/pages/search-results.js': ['resultados'],
  'assets/js/pages/profile/professional-services-section.js': ['perfil', 'perfil-profissional'],
  'assets/js/patterns/budget-flow.js': ['detalhe-anuncio', 'perfil'],
  'assets/js/pages/orcamento.js': ['orcamento'],
  'assets/js/pages/admin-anuncio-revisao.js': ['admin-anuncio-revisao'],
  'assets/js/pages/admin-service-moderation.js': ['admin'],
};
for (const [file, pages] of Object.entries(users)) {
  const source = read(file);
  assert.ok(source.includes('KontratServicePrice('), file + ' usa o preço de todos');
  assert.ok(!/riceLabel \|\| ["']Sob orçamento["']/.test(source), file + ' ainda monta o próprio preço');
  for (const page of pages) {
    const html = read(page + '.html'), at = html.indexOf('core/service-price.js?v='), used = html.indexOf(file + '?v=');
    const deferred = (index) => /\sdefer/.test(html.slice(html.lastIndexOf('<script', index), html.indexOf('>', index)));
    assert.ok(at > 0 && used > at && (!deferred(at) || deferred(used)), page + ' carrega service-price antes de ' + path.basename(file));
  }
}
// Editar o anúncio devolve o valor no jeito do campo, sem virar outro número ao salvar.
assert.ok(read('assets/js/pages/service-form-experience.js').includes("KontratServicePrice.field(service)"));
assert.strictEqual(price.field({ priceValue: 49.9 }), '49,90');
assert.strictEqual(price.field({ priceLabel: '1.200,00' }), '1.200,00');
assert.strictEqual(price.field({ priceMode: 'quote' }), '');
console.log('Service price: PASS');
