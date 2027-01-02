'use strict';
// Botão direito do mouse seleciona o pedido; toque longo continua abrindo o menu.
const fs = require('fs'), assert = require('node:assert/strict');
const js = fs.readFileSync('assets/js/pages/pedidos.js', 'utf8').replace(/\r\n/g, '\n');
assert.match(js, /pointerKind !== 'mouse'[\s\S]{0,120}openContextMenu\(card\)/);
assert.match(js, /toggleCardSelected\(card\);\n\s*selecting = refreshCards\(\)/);
assert.match(fs.readFileSync('assets/css/components/cards/order-card.css', 'utf8'), /orders-is-selecting \.order-card__more/);
assert.match(fs.readFileSync('assets/js/pages/pedidos/orders-action-panels.js', 'utf8'), /closest\('\.orders-list \.order-card'\)\) return;/);
console.log('PASS pedidos right click select');
