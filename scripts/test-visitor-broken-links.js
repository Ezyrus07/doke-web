// Link velho ou quebrado explica o que houve em vez de abrir outra tela em silêncio.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

assert.match(read('assets/js/pages/home/publications.js'), /else root\.DokeDialog\?\.alert\('Essa publicação não está mais disponível\.'/);
assert.match(read('assets/js/pages/comunidade.js'), /params\.get\('communityAccess'\)/);
assert.match(read('perfil.html'), /Perfil não encontrado<\/strong>[\s\S]{0,400}href="resultados\.html\?type=users"/);
assert.match(read('assets/js/pages/search/server-results-surface.js'), /query && hasFilters\(context\) \? 'Explorar serviços com estes filtros' : 'Explorar serviços'/);
console.log('PASS visitor broken links');
