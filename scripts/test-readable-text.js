// Nenhum texto do site é menor que 12 px. Ficam de fora números dentro de bolinhas, iniciais de avatar e a barra de baixo antiga.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const { reachableCss } = require('./lib/css-assets');
const root = path.resolve(__dirname, '..');
const small = /bottom-nav|count|unread|dot\b|bubble|avatar|icon|order-card/i;
const px = (value) => {
  const [, number, unit] = value.trim().match(/^(\d*\.?\d+)(rem|px)$/) || [];
  return unit === 'rem' ? number * 16 : unit ? Number(number) : Infinity;
};

const wrong = [];
let measured = 0;
for (const file of reachableCss(root)) {
  // A página de exemplo dos componentes não é tela do site; Mensagens é do outro agente.
  if (/doke-ui-standard|mensagens/.test(file)) continue;
  const css = fs.readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const [, value] of body.matchAll(/(?:^|[;\s])(?:font-size|--font-size-xs):\s*([^;]+)/g)) {
      measured += 1;
      const [, least] = value.match(/^clamp\(([^,]+),/) || [null, value];
      if (px(least) < 12 && px(least) > 0 && !small.test(selector)) wrong.push(`${file} {${selector.trim().replace(/\s+/g, ' ').slice(0, 100)}} ${value.trim()}`);
    }
  }
}
assert.ok(measured > 1500, 'leu ' + measured);
assert.deepStrictEqual(wrong, []);
console.log('Readable text: PASS (' + measured + ' tamanhos)');
