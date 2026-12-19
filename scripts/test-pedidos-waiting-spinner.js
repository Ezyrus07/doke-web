'use strict';
// Quando o próximo passo é da outra pessoa, o ícone da próxima ação é o carregamento padrão.
const fs = require('fs'), assert = require('node:assert/strict');
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const render = read('assets/js/pages/pedidos/orders-render.js');
assert.match(render, /classList\.toggle\('doke-loading-spinner', waiting\)/);
assert.match(read('assets/js/pages/pedidos/orders-intelligence.js'), /waiting: true,\n        title: 'Aguardando o cliente pagar'/);
console.log('PASS pedidos waiting spinner');
