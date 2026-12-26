'use strict';
// Anexo no primeiro passo (fotos e PDF) e campo de mensagem sem zoom no iPhone.
const assert = require('assert');
const fs = require('fs');
const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

const line = read('assets/js/patterns/budget-modal.js').split('\n').find(l => l.includes('budget-wizard-dialog doke-native-overlay'));
const modal = JSON.parse(line.slice(line.indexOf('"'), line.lastIndexOf('"') + 1));
for (const html of [modal, read('orcamento.html')]) {
  const file = html.indexOf('type="file"');
  assert(file > html.indexOf('data-details-count'), 'anexo depois da descrição');
  assert(file < html.indexOf('data-step-panel="prazo"'), 'anexo ainda no primeiro passo');
}
for (const script of ['assets/js/patterns/budget-flow.js', 'assets/js/pages/orcamento.js']) {
  const code = read(script);
  assert(!code.includes('filesInput.disabled'), script + ': anexo ativo');
  assert(code.includes('submissionIntent.sent.has(key)'), script + ': não repete envio');
  assert(code.includes('Seu pedido foi criado, mas uma foto não foi enviada'), script + ': falha explicada');
  assert(code.includes('Vídeo ainda não é aceito'), script);
}
const composer = read('assets/css/components/chat-composer.css');
for (const rule of composer.match(/[^{}]*composer(?:__input| textarea)[^{}]*\{[^{}]*font-size[^{}]*\}/g)) {
  assert(!/--k-text-(small|caption)/.test(rule), 'campo abaixo de 16px dá zoom no iPhone: ' + rule);
}
console.log('PASS budget attachments and mobile message field');
