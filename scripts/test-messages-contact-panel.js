'use strict';
// A área do contato reúne as fotos e os arquivos da conversa; áudio fica de fora.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '../assets/js/pages/mensagens.js'), 'utf8').replace(/\r\n/g, '\n');
const match = source.match(/  const collectConversationFiles = [\s\S]*?\n  };\n/);
assert.ok(match, 'collectConversationFiles');
const collect = new Function(`${match[0]}; return collectConversationFiles;`)();

const files = collect([
  { type: 'text', text: 'oi' },
  { type: 'image', attachment: { name: 'antes.jpg', url: 'https://x/antes' } },
  { type: 'audio', attachment: { name: 'voz.webm', url: 'https://x/voz' } },
  { type: 'attachment', attachments: [{ name: 'nota.pdf' }, { name: 'recibo.pdf' }] },
]);
assert.deepStrictEqual(files.map((file) => file.name), ['recibo.pdf', 'nota.pdf', 'antes.jpg'], 'mais novos primeiro, sem áudio');
assert.deepStrictEqual(files.map((file) => file.image), [false, false, true]);
assert.deepStrictEqual(collect(undefined), []);

const html = fs.readFileSync(path.join(__dirname, '../mensagens.html'), 'utf8');
assert.match(html, /class="messages-thread__profile"[^>]*data-thread-contact[^>]*role="button"/);
assert.match(source, /\$\{escapeHtml\(file\.name\)\}/, 'nome de arquivo escapado');
console.log('PASS messages contact panel');
