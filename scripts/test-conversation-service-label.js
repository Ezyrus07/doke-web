'use strict';
// A lista mostra o serviço de cada conversa; sem nome de serviço, não inventa um.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '../assets/js/pages/mensagens.js'), 'utf8').replace(/\r\n/g, '\n');
const match = source.match(/  const getConversationServiceLabel = [\s\S]*?\n  };\n/);
assert.ok(match, 'getConversationServiceLabel');
const label = new Function(`${match[0]}; return getConversationServiceLabel;`)();

assert.strictEqual(label({ order: { title: 'Limpeza residencial' } }), 'Limpeza residencial');
assert.strictEqual(label({ order: { title: 'Pedido de serviço', serviceTitle: 'Pintura de sala' } }), 'Pintura de sala');
assert.strictEqual(label({ orderTitle: ' Jardinagem ' }), 'Jardinagem');
assert.strictEqual(label({ order: { title: 'Pedido de serviço' } }), '');
assert.strictEqual(label({}), '');
assert.match(source, /message-item__service">\$\{escapeHtml\(serviceLabel\)\}/);
console.log('PASS conversation service label');
