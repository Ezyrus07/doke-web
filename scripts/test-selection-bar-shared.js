'use strict';
// Uma só barra de seleção em Pedidos, Notificações, Mensagens e nos anúncios do profissional.
const fs = require('fs'), assert = require('node:assert/strict');
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
for (const page of ['pedidos.html', 'notificacoes.html', 'mensagens.html', 'perfil-profissional.html']) {
  assert.match(read(page), /class="doke-selection-bar"/, page);
  assert.doesNotMatch(read(page), /messages-selection-bar|profile-service-selection-bar__|data-notifications-select-panel/, page);
}
assert.match(read('assets/css/components/cards/selectable-card.css'), /\.doke-selection-bar \{[^}]*position: fixed/);
assert.match(read('assets/css/pages/professional-profile-editor.css'), /cards\/selectable-card\.css/);
assert.match(read('assets/js/pages/notificacoes.js'), /data-notifications-select-all/);
console.log('PASS shared selection bar');
