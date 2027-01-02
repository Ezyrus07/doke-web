'use strict';
// Cada etapa aberta do pedido diz o que acontece agora, do ponto de vista de quem olha.
const assert = require('assert');
const fs = require('fs');

const source = fs.readFileSync('assets/js/pages/pedidos-local-orders.js', 'utf8').replace(/\r\n/g, '\n');
const body = source.match(/function getNextStepText[\s\S]*?\n  }\n/)[0];
const next = new Function(`${body}; return getNextStepText;`)();

for (const professional of [true, false]) {
  for (const status of ['pending', 'accepted', 'quoted', 'in_progress']) assert(next(status, professional), status);
  for (const status of ['completed', 'cancelled']) assert.strictEqual(next(status, professional), '');
}
assert.strictEqual(next('quoted', false), 'Confira a proposta e pague para começar.');
assert.strictEqual(next('in_progress', true, { completion: true }), 'Aguardando o cliente confirmar.');
assert.strictEqual(next('in_progress', false, { openCharge: true }), 'Pague a cobrança pela conversa.');
assert(source.includes('${nextStep ? `<p class="order-card__note">'), 'o cartão mostra a frase');
console.log('PASS order-next-step');
