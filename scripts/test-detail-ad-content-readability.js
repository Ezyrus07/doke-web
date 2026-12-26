// Página do anúncio: listas sem marcador dobrado nem corte dentro de parênteses; sem avaliação não vira "Novo avaliação".
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'assets/js/pages/detalhe-anuncio.js'), 'utf8');
const pick = (name) => source.match(new RegExp(`const ${name} = [\\s\\S]*?\\n  };`))[0];
const { splitItems, getReviewLabel } = new Function(
  `${pick('firstCount')}\n${source.match(/const formatCount = .*/)[0]}\n${pick('getReviewLabel')}\n${pick('splitItems')}\nreturn { splitItems, getReviewLabel };`
)();

assert.deepEqual(splitItems('• Peças (dobradiças, corrediças ou chapas)\n• Frete'), ['Peças (dobradiças, corrediças ou chapas)', 'Frete']);
assert.deepEqual(splitItems('Peças (dobradiças, corrediças), Frete; - Montagem'), ['Peças (dobradiças, corrediças)', 'Frete', 'Montagem']);
assert.deepEqual(splitItems(['✓ Limpeza', '  ']), ['Limpeza']);
assert.deepEqual(splitItems(null), []);

assert.equal(getReviewLabel({ reviews: '0 avaliações' }), 'Sem avaliações ainda');
assert.equal(getReviewLabel({ reviewsCount: 0 }), 'Sem avaliações ainda');
assert.equal(getReviewLabel({ reviewsCount: 1 }), '1 avaliação');
assert.equal(getReviewLabel({ reviews: '128 avaliações' }), '128 avaliações');

assert.match(source, /node\.closest\('div'\)\.hidden = !isInformed\(value\)/);
assert.match(fs.readFileSync(path.join(root, 'assets/css/pages/detalhe-anuncio.css'), 'utf8'), /--detail-text-wrap: pre-line;/);
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
assert.match(read('assets/js/components/public-service-card.js'), /reviews === 1 \? ' avaliação\)' : ' avaliações\)'/);
assert.match(read('assets/js/components/mobile-app-shell.js'), /text === 'Adicionar endereço' \? 'Endereço' : text/);
console.log('PASS detail-ad content readability');
