'use strict';
// Toda confirmação usa a janela padrão e diz no botão o que vai fazer.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
const problems = [];
for (const file of walk(path.join(root, 'assets/js')).filter((name) => name.endsWith('.js'))) {
  const source = fs.readFileSync(file, 'utf8');
  const name = path.relative(root, file).replace(/\\/g, '/');
  source.split('\n').forEach((line, index) => {
    // A janela padrão só lê confirmText: qualquer outro nome vira "Confirmar".
    if (/\bconfirmLabel\b/.test(line) && !name.endsWith('system-dialog.js')) problems.push(`${name}:${index + 1} usa confirmLabel`);
    if (/\bwindow\.(confirm|alert|prompt)\(/.test(line)) problems.push(`${name}:${index + 1} usa a caixa do navegador`);
  });
}
assert.deepStrictEqual(problems, []);
console.log('PASS janelas de confirmação no padrão');
