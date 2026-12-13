'use strict';
// A seleção é uma barra fina: não empurra a lista, "Ver pedido" abre a janela real e o toque no título só marca.
const fs = require('fs'), assert = require('node:assert/strict');
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const html = read('pedidos.html'), js = read('assets/js/pages/pedidos.js');
assert.match(html, /data-orders-selection-bar[^>]*hidden/);
assert.doesNotMatch(html, /orders-select-panel|orders-action-controls|data-orders-select-mode/);
assert.doesNotMatch(js, /data-orders-select-panel/);
assert.match(js, /closest\('\[data-orders-selection-bar\]'\)/);
assert.match(js, /details\?\.open\(card\.querySelector/);
assert.match(read('assets/js/pages/pedidos/orders-details.js'), /closest\('\.orders-is-selecting'\) \|\| \(!detailButton/);
assert.match(read('assets/css/pages/pedidos/orders-command-center.css'), /\.orders-selection-bar \{[^}]*position: fixed/);
console.log('PASS pedidos selection bar');
