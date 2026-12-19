// O "X" da busca de Mensagens limpa o texto e só aparece quando há texto.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const html = read('mensagens.html');
const js = read('assets/js/pages/mensagens.js');

const button = html.match(/<button class="messages-sidebar-search__close[^>]*>/)?.[0] || '';
assert.match(button, /aria-label="Limpar busca"/);
assert.match(button, /data-messages-search-clear/);
assert.match(button, /\shidden[\s>]/, 'começa escondido');
assert.match(js, /button\.hidden = empty/);
assert.match(js, /data-messages-search-clear/);
assert.doesNotMatch(js, /is-messages-header-search-open['"]\s*,\s*willOpen/);

// Nenhuma regra pode forçar o botão a aparecer enquanto está escondido.
for (const file of [
  'assets/css/pages/chat-workspace-layout-contract.css',
  'assets/css/pages/chat-interaction-surface.css'
]) assert.match(read(file), /messages-sidebar-search__close:where\(:not\(\[hidden\]\)\)/, file);
assert.match(read('assets/css/components/search/search-field.css'), /button\[aria-label\*="busca" i\]\r?\n\):where\(:not\(\[hidden\]\)\) \{/);

console.log('OK: limpar busca em Mensagens');
