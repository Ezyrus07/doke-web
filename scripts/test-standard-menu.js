'use strict';
// Menus suspensos seguem o menu das mensagens: sem contorno, canto 16 e a mesma sombra.
const fs = require('fs'), assert = require('node:assert/strict');
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const tokens = read('assets/css/core/tokens.css');
assert.match(tokens, /--dropdown-border: 0;/);
assert.match(tokens, /--dropdown-radius: 16px;/);
for (const file of ['pedidos.html', 'inicio.html', 'notificacoes.html']) assert.ok(read(file).includes('chat-message-menu.css'), file);
assert.match(read('assets/js/pages/pedidos.js'), /doke-menu-surface/);
assert.match(read('assets/js/pages/notificacoes.js'), /doke-chat-menu__item/);
assert.doesNotMatch(read('inicio.html'), /home-location-popover__(header|eyebrow|close)/);
// A superfície não pode definir display: isso abria todos os menus fechados.
assert.doesNotMatch(read('assets/css/components/chat-message-menu.css').match(/\.doke-menu-surface \{[^}]*\}/)[0], /display:/);
// Um "$&" solto no lugar de </head> aparece como texto no topo da página.
for (const page of require('node:fs').readdirSync('.').filter((name) => name.endsWith('.html'))) {
  const html = require('node:fs').readFileSync(page, 'utf8');
  require('node:assert/strict').ok(!/^\$&\s*$/m.test(html), page);
}
console.log('PASS standard menu');
