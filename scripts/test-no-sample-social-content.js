'use strict';
// Nenhuma tela traz publicação, curtida ou comentário de exemplo, nem a janela que os mostrava.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const pages = fs.readdirSync(root).filter((file) => file.endsWith('.html'));
for (const file of [...pages, 'assets/js/core/app.js']) {
  assert.ok(!/data-before-after-(trigger|preview)|pages\/home\/before-after\.js/.test(read(file)), `${file} ainda traz o exemplo`);
}
assert.ok(!fs.existsSync(path.join(root, 'assets/js/pages/home/before-after.js')), 'o arquivo de exemplos voltou');
console.log('No sample social content: PASS');
