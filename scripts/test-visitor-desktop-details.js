// Título focado pelo leitor de tela não ganha caixa; nome de usuário comprido não some em reticências.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

assert.match(read('assets/css/core/accessibility-experience.css'), /h1\[tabindex="-1"\]:focus:not\(\[data-doke-focus-visible="true"\]\),/);
assert.match(read('assets/css/components/cards/professional-showcase-card.css'), /__name \{ max-width: 100%; overflow-wrap: anywhere; \}/);
console.log('PASS visitor desktop details');
