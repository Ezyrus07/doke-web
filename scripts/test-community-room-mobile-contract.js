/* Sala de comunidade no celular e no tablet: caixa de escrever fixa acima do menu de baixo no celular, sala do tamanho da tela
   no tablet, ações com área de toque de 44px e nada de position: sticky (o overflow-x global em html e body impede o sticky de grudar). */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const css = read('assets/css/pages/comunidade/room.css');
const html = read('comunidade.html');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

const block = (query) => {
  const start = css.indexOf(`@media (${query}) {`, css.indexOf('Celular: a caixa de escrever fica fixa'));
  if (start < 0) return '';
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}') { depth -= 1; if (depth === 0) return css.slice(start, i + 1); }
  }
  return '';
};
const phone = block('max-width: 760px');
const touch = css.slice(css.indexOf('Celular e tablet são de toque'));

check(/\.community-room__composer \{[^}]*position: fixed;[^}]*inset-inline: 0;/.test(phone), 'no celular a caixa de escrever é fixa e ocupa a largura toda');
check(/inset-block-end: calc\(var\(--bottom-nav-height, 66px\)/.test(phone), 'a caixa fica acima do menu de baixo, pela altura que o próprio menu publica');
check(!/position:\s*sticky/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), 'sticky não funciona nesta página: html e body têm overflow-x: hidden');
check(/community-room__panes:has\(\.community-room__details:not\(\[hidden\]\)\) \.community-room__composer \{\s*display: none;/.test(phone), 'com os detalhes abertos a caixa de escrever não aparece por baixo da gaveta');
check(/\.community-room__post \{\s*grid-template-columns: auto minmax\(0, 1fr\);/.test(phone), 'no celular o balão usa a largura toda ao lado do avatar');
check(/\.community-room__post-actions \.doke-btn \{\s*min-block-size: 44px;/.test(touch), 'Curtir, Comentar, Apagar e Fixar têm 44px de área de toque abaixo de 1024px');
const tablet = css.slice(css.indexOf('Tablet (761 a 1023px)'), css.indexOf('Celular: a caixa de escrever fica fixa'));
check(/min-width: 761px\) and \(max-width: 1023px\)/.test(tablet) && /block-size: max\(480px, calc\(100dvh - 114px - max\(16px, 1\.8vw\) - 5vw\)\)/.test(tablet) && /overflow: hidden/.test(tablet), 'no tablet a sala ocupa a tela (100dvh menos o que a página gasta) e a lista rola por dentro');
check(!/!important/.test(phone + touch), 'sem !important');

const tag = (html.match(/comunidade-foundation\.css\?v=([\w-]+)/) || [])[1];
check(Boolean(tag) && read('assets/js/core/app.js').includes(tag) && read('assets/css/pages/comunidade-foundation.css').includes(tag), 'cadeia de versões da comunidade desencontrada');

if (failures.length) {
  console.error('Community room mobile contract: FAILED');
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}
console.log('Community room mobile contract: OK');
