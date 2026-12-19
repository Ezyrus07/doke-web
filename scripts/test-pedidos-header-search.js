'use strict';
// A lupa de Pedidos filtra a própria lista, no cabeçalho do computador e no do celular.
const fs = require('fs'), assert = require('node:assert/strict');
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const js = read('assets/js/pages/pedidos.js');
assert.match(js, /headerSearchInput\?\.addEventListener\('input', filterFromHeader\)/);
assert.match(js, /headerSearchForm\?\.classList\.toggle\('is-expanded', expanded\)/);
assert.doesNotMatch(js, /mobileHeaderSearchQuery/);
assert.match(read('assets/js/core/navigation-registry.js'), /title: 'Pedidos'[^\n]*inlineSearch: 'orders'/);
assert.match(read('assets/js/components/mobile-app-shell.js'), /orders: '#orders-mobile-search'/);
assert.match(read('pedidos.html'), /id="orders-mobile-search"/);
console.log('PASS pedidos header search');
