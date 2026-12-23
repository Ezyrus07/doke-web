'use strict';
// Cartão: toque abre o detalhe e só há botão quando há algo a fazer. Detalhe: pagar, etapas e nada de enchimento.
const fs = require('fs'), assert = require('node:assert/strict');
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const cards = read('assets/js/pages/pedidos-local-orders.js');
const detail = read('assets/js/pages/pedidos/orders-details.js');
const repo = read('assets/js/repositories/orders-repository.js');

assert.match(cards, /data-order-open="details"><span>Ver detalhes<\/span>/);
assert.match(cards, /<h2><button class="order-card__title" type="button" data-order-open="details">/);
assert.doesNotMatch(cards, /renderOrderPath|Materiais a alinhar|Escopo enviado pelo orçamento/);
assert.match(cards, /article\.dataset\.pathStep = String\(pathStep\)/);
assert.match(detail, /const payNow = /);
assert.match(detail, /payNow \? 'Pagar proposta' : 'Abrir conversa'/);
assert.match(detail, /event\.target\.closest\('\.orders-is-selecting'\)/);

const money = repo.match(/  function toCurrencyLabel[\s\S]*?\n  }\n/);
assert.match(new Function(money[0] + 'return toCurrencyLabel;')()(180), /^R\$\s180,00$/);
assert.doesNotMatch(repo, /providerInitials[^\n]*'DK'|clientInitials[^\n]*'CL'/);
assert.doesNotMatch(read('pedidos.html'), /orders-ai-assistant/);
console.log('PASS pedidos card and detail');
// Cada lado lê a proposta do seu ponto de vista, e o detalhe repete o texto do cartão.
assert.match(cards, /professionalView \? 'Proposta enviada' : 'Proposta recebida'/);
assert.match(cards, /article\.dataset\.detailStatus = statusText;/);
