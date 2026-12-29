'use strict';
// Um traço: enviada. Dois: vista. Só nas minhas mensagens, e só com o que o servidor gravou.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '../assets/js/pages/mensagens.js'), 'utf8').replace(/\r\n/g, '\n');
const match = source.match(/  const renderMessageReceipt = [\s\S]*?\n  };\n/);
assert.ok(match, 'renderMessageReceipt');
const receipt = new Function(`${match[0]}; return renderMessageReceipt;`)();

assert.match(receipt({ mine: true, id: 'a', read: true }), /aria-label="Vista"/);
assert.match(receipt({ mine: true, id: 'a', read: false }), /aria-label="Enviada"/);
assert.match(receipt({ mine: true, deliveryState: 'confirmed' }), /aria-label="Enviada"/);
// Enviando: um relógio na linha do horário, no lugar dos traços, sem linha a mais no balão.
assert.match(receipt({ mine: true, deliveryState: 'pending' }), /aria-label="Enviando"/);
assert.doesNotMatch(receipt({ mine: true, deliveryState: 'pending' }), /Vista|Enviada/);
assert.strictEqual(receipt({ mine: true, id: 'a', deliveryState: 'recoverable' }), '', 'sem confirmação não marca');
const delivery = source.match(/  const renderMessageDelivery = [\s\S]*?\n  };\n/);
assert.ok(delivery, 'renderMessageDelivery');
assert.strictEqual(new Function('escapeHtml', 'deliveryLabels', `${delivery[0]}; return renderMessageDelivery;`)(String, {})({ deliveryState: 'pending' }), '', 'enviando não acrescenta linha');
assert.strictEqual(receipt({ mine: false, id: 'a', read: true }), '');
assert.match(source, /read: message\?\.read === true \|\| message\?\.status === "read",/);
assert.doesNotMatch(source, /<span>\$\{escapeHtml\(message\.mine \? "Você"/);
console.log('PASS messages read receipts');
