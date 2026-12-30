// O download adiantado só ajuda se for do mesmo endereço que a página pede; senão, baixa duas vezes.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'assets/js/core/app.js'), 'utf8');
const wrong = [];
for (const [name, kind] of [['INTERNAL_VIEW_STYLE_HINTS', 'css'], ['INTERNAL_VIEW_SCRIPT_HINTS', 'js']]) {
  const source = app.match(new RegExp(`const ${name} = (\\{[\\s\\S]*?\\n\\});`));
  assert.ok(source, name + ' existe');
  for (const [route, hints] of Object.entries(new Function('return ' + source[1])())) {
    const page = fs.readFileSync(path.join(root, route), 'utf8');
    hints.forEach((hint) => { if (!hint.split('?')[0].endsWith('.' + kind) || !page.includes(`"${hint}"`)) wrong.push(`${route} ${hint}`); });
  }
}
assert.deepStrictEqual(wrong, [], 'adiantado com endereço diferente do da página');
console.log('Preload hints: PASS');
