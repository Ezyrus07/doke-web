// O painel de filtros abre por baixo no celular e no tablet: os dois cantos de cima arredondados.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

assert.doesNotMatch(read('assets/css/pages/results/visual-hierarchy.css'), /border-radius:\s*0 20px 20px 0/);
assert.match(read('assets/css/pages/search-results/responsive-pass.css'), /border-radius: var\(--radius-xl\) var\(--radius-xl\) 0 0;/);
console.log('PASS filter sheet corners');
