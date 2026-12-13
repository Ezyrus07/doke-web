'use strict';
// Comprovante: sem textos de simulação, sem cartões dentro de cartão e um só botão no rodapé.
const fs = require('fs'), assert = require('node:assert/strict');
const html = fs.readFileSync('carteira.html', 'utf8');
const modal = html.slice(html.indexOf('data-wallet-transaction-receipt-modal'), html.indexOf('data-wallet-toast-region'));
assert.doesNotMatch(modal, /mockado|Retornar|__eyebrow|<article>/);
assert.match(modal, /<dl class="wallet-transaction-receipt-grid"/);
assert.equal((modal.match(/doke-btn /g) || []).length, 1);
assert.doesNotMatch(fs.readFileSync('assets/js/pages/carteira.js', 'utf8'), /getReceiptDescription = /);
console.log('PASS wallet receipt modal');
