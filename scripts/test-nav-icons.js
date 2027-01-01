'use strict';
// Os símbolos dos menus são os mesmos em todo o site, e nenhum desenho fica com o código aberto.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

const files = fs.readdirSync(root).filter((name) => name.endsWith('.html'));
(function walk(folder) {
  for (const entry of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
    const file = folder + '/' + entry.name;
    if (entry.isDirectory()) walk(file); else if (file.endsWith('.js')) files.push(file);
  }
})('assets/js');
const text = new Map(files.map((name) => [name, fs.readFileSync(path.join(root, name), 'utf8')]));

// Começo de cada desenho antigo.
const OLD = ['M3 10.5 12 3', 'M9 8V6.5a3', 'M9 9V7a3', 'M7 5.5h10', 'M6 5.5h12v13', 'M4 6h16v10H8', 'M12 4.75a4',
  'M3.5 18c', 'M5 13.5V10l10-4', 'M5 19c1.', 'M5 20c.8', 'M5 20a7', 'm18.2 5.8', 'M4 10v4h3l10 5', 'M4 14v-2a8'];
const left = [];
for (const [name, content] of text) for (const old of OLD) if (content.includes(old)) left.push(name + ' ' + old);
assert.deepEqual(left, [], 'desenho antigo');

for (const name of files.filter((file) => file.endsWith('.html'))) {
  const content = text.get(name);
  assert.equal((content.match(/<\/svg/g) || []).length, (content.match(/<svg\b/g) || []).length, 'desenho sem fechamento em ' + name);
}
const drawer = text.get('assets/js/ui/mobile-drawer-standard.js');
for (const start of ['M3 10a2', 'M6 2 3 6v14', 'm9 14 2 2 4-4', 'M7.9 20A9', 'M6 8a6', 'M16 21v-2a4', 'M19 21v-2a4', 'M12.2 2h-.4']) {
  assert.ok(drawer.includes(start), 'menu do celular sem o desenho novo ' + start);
}
assert.ok(!fs.readFileSync(path.join(root, 'assets/css/core/layout/shell.css'), 'utf8').includes('--nav-icon-color'), 'o menu do computador usa uma cor só');
console.log('PASS símbolos dos menus');
