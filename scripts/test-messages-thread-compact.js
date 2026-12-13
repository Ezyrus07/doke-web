#!/usr/bin/env node
'use strict';

// Conversa compacta: pedido recolhido numa linha, cobrança com um status só e uma busca só.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const page = read('mensagens.html');
const script = read('assets/js/pages/mensagens.js');
const toast = read('assets/js/components/operational-event-toast.js');

const card = script.slice(script.indexOf('const renderLinkedOrderContext'), script.indexOf('const syncPaymentFlowFromQuery'));
const details = card.slice(card.indexOf('<details'), card.indexOf('</details>'));
assert(details.includes('messages-order-card__summary-title'), 'o resumo recolhido mostra o serviço');
assert(card.includes('openOrderDetails.has(activeId)'), 'o cartão aberto continua aberto ao redesenhar');
assert(details.includes('data-messages-cancel-order'), 'cancelar fica dentro de "Ver pedido"');
assert(!details.includes('data-messages-accept-order') && !details.includes('data-messages-decline-order'), 'decisões não ficam escondidas');
assert(card.indexOf('${decisionButtons ?') > card.indexOf('</details>'), 'decisões aparecem com o cartão fechado');
assert(card.includes("!primaryAttrs.includes('disabled')"), 'botão sem ação não aparece');

assert(!page.includes('data-thread-search-toggle'), 'a lupa repetida saiu do topo');
assert(script.includes('{ id: "search", label: "Buscar na conversa" }'), 'a busca continua no menu');

assert(!page.includes('messages-thread__action--order'), 'o "Ver pedido" repetido saiu do topo');
assert(details.includes('data-messages-open-order-detail'), 'a página do pedido continua acessível pelo cartão');

const charge = script.slice(script.indexOf('if (message[VERIFIED_QUOTE]?.charge) {'), script.indexOf('if (message[VERIFIED_QUOTE]?.paid) {'));
assert(charge.includes('label: ""') && charge.includes('details: []'), 'a cobrança mostra um status só');
assert(charge.includes('data-message-pay-quote'), 'o cliente continua podendo pagar');
assert(charge.includes('passive: paid || professionalView'), 'profissional não recebe botão de pagar');

assert(!/Profissional Doke|Cliente Doke/.test(script), 'sem o nome antigo da marca');
assert(toast.includes("' aguarda sua atenção.'"), 'aviso no singular');
assert(!read('assets/css/pages/chat-thread-interaction-contract.css').includes('!important'), 'sem !important');

console.log('ok: conversa compacta');
