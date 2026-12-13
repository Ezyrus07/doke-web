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
const migration = read('supabase/migrations/20261213200000_staging_finance_sandbox_payment_method.sql');
assert.equal(migration.split("v_method not in ('pix', 'credit_card')").length, 3, 'as duas funções validam a forma');
assert.match(html, /name="payment-test-method" value="pix" checked/);
assert.ok(!/cc-number|cc-csc/.test(html.slice(html.indexOf('payment-summary__methods'))), 'sem dados de cartão');
assert.match(js, /payQuoteSandbox\(orderId, quoteCents, chosenTestMethod\(\)\)/);
// Pontos são só demonstração: aparecem, mas desligados e explicados.
assert.match(html, /data-payment-test-points[\s\S]{0,400}Em breve[\s\S]{0,200}type="checkbox" disabled/);
console.log('PASS payment compact');
