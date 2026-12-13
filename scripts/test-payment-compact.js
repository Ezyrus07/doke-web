'use strict';
// O pagamento de teste é um cartão só: sem formas indisponíveis, sem passos e sem caixa de marcar.
const fs = require('fs'), assert = require('node:assert/strict');
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const html = read('pagamento-profissional.html'), js = read('assets/js/pages/pagamento-profissional.js');
assert.match(html, /class="payment-main-column" data-payment-full/);
assert.match(html, /data-payment-test-note hidden/);
assert.ok(!html.includes('ao lado antes de pagar') || html.indexOf('data-payment-full') < html.indexOf('ao lado antes de pagar'));
assert.match(js, /querySelectorAll\('\[data-payment-full\]'\)\.forEach\(\(node\) => node\.remove\(\)\)/);
assert.ok(js.indexOf('node.remove()') < js.indexOf('const confirmInput ='), 'remover antes de ler a tela');
assert.match(js, /confirmInput \? confirmInput\.checked : isQuoteCheckout/);
console.log('PASS payment compact');
