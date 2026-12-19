/* Sala de comunidade no celular e no tablet: no celular a sala em tela cheia como a conversa do Mensagens (sem o menu de baixo), sala do tamanho da tela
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
  const start = css.indexOf(`@media (${query}) {`, css.indexOf('Celular: dentro de uma comunidade a sala ocupa a tela inteira'));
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

check(/\.community-room \{\s*position: fixed;\s*inset: 0;/.test(phone), 'no celular a sala ocupa a tela inteira');
check(/:is\(\.bottom-nav, \.doke-mobile-shell, \.doke-mobile-bottom-nav\) \{\s*display: none;/.test(phone) && /\.communities-mobile-header \{\s*display: none;/.test(css), 'com a sala aberta as barras de cima e de baixo somem, como no Mensagens');
check(!/\.community-room__composer \{[^}]*position: fixed/.test(phone), 'a caixa de escrever é a última linha da sala, sem flutuar sobre a conversa');
// Única exceção: a barra de ações do editor de regras gruda dentro do painel das regras, que é quem rola (não o body).
const withoutRulesActions = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/form\.community-rules \.community-rules__actions \{[^}]*\}/, '');
check(!/position:\s*sticky/.test(withoutRulesActions), 'sticky não funciona nesta página: html e body têm overflow-x: hidden (só vale dentro do painel das regras)');
check(/community-room__panes:has\(\.community-room__details:not\(\[hidden\]\)\) \.community-room__composer \{\s*display: none;/.test(phone), 'com os detalhes abertos a caixa de escrever não aparece por baixo da gaveta');
check(/\.community-room__post \{\s*grid-template-columns: auto minmax\(0, 1fr\);/.test(phone), 'no celular o balão usa a largura toda ao lado do avatar');
check(/\.community-room__post-actions \.doke-btn,\s*body\[data-page="comunidade"\] \.community-room__comment \.doke-btn \{\s*min-block-size: 44px;/.test(touch), 'as ações da publicação e do comentário têm 44px de área de toque abaixo de 1024px');
const tablet = css.slice(css.indexOf('Tablet (761 a 1023px)'), css.indexOf('Celular: dentro de uma comunidade a sala ocupa a tela inteira'));
check(/min-width: 761px\) and \(max-width: 1023px\)/.test(tablet) && /block-size: max\(480px, calc\(100dvh - var\(--community-page-chrome\)\)\)/.test(tablet) && /overflow: hidden/.test(tablet), 'no tablet a sala ocupa a tela (100dvh menos o que a página gasta) e a lista rola por dentro');
const roomCss = css.replace(/\r\n/g, '\n');
check(/--community-page-chrome: calc\(70px \+ max\(16px, 1\.8vw\) \+ 44px \+ min\(5vw, 56px\)\);/.test(roomCss), 'a variável --community-page-chrome soma a barra, o respiro de cima e o de baixo');
check(/@media \(min-width: 1181px\) \{\s*body\[data-page="comunidade"\] \.community-app \{\s*--community-page-chrome: calc\(var\(--community-app-inset\) \* 2\);\s*--community-sidebar-width: clamp\(380px, 28vw, 460px\);/.test(roomCss), 'sem a barra (a partir de 1181px) a sala tem a tela menos o respiro de cima e de baixo e a coluna do Mensagens (380 a 460px)');
check(/@media \(min-width: 1024px\) and \(max-width: 1180px\) \{\s*body\[data-page="comunidade"\] \{\s*--community-app-inset: clamp\(8px, 1vw, 14px\);\s*\}\s*body\[data-page="comunidade"\] \.community-app \{\s*--community-page-chrome: calc\(70px \+ var\(--community-app-inset\) \* 2\);\s*--community-sidebar-width: clamp\(340px, 33vw, 410px\);/.test(roomCss), 'de 1024 a 1180px a barra soma 70px e a coluna é a compacta do Mensagens (340 a 410px)');
check(/--community-app-inset: clamp\(10px, 1\.15vw, 18px\);\s*--community-panel-radius: clamp\(20px, 1\.7vw, 28px\);\s*--community-panel-border: rgba\(31, 95, 174, 0\.14\);/.test(roomCss), 'respiro, raio e borda da sala são os da superfície do Mensagens');
check(/min-block-size: 58px;\s*padding: 8px clamp\(18px, 1\.55vw, 24px\);/.test(roomCss) && /min-block-size: 76px;\s*padding: 8px 12px;/.test(roomCss), 'cabeçalho e caixa de escrever têm as medidas do Mensagens (58px/8px no cabeçalho; 76px/8px na caixa)');
check(/block-size: max\(480px, calc\(100dvh - var\(--community-page-chrome\)\)\);/.test(roomCss.slice(0, roomCss.indexOf('Como no Mensagens'))), 'no computador a sala também tem a altura da tela e a página não rola');
check(/min-width: 761px\) and \(max-width: 1180px\) \{\s*body\[data-page="comunidade"\]:has\(\.communities-page\[data-community-view="room"\]\) > \.app-shell > \.page > \.page__content \{\s*min-block-size: 0;/.test(roomCss), 'com a barra visível (761 a 1180px) a área da página não pede a tela inteira por cima da barra');
check(!/!important/.test(phone + touch), 'sem !important');

const discovery = read('assets/css/pages/comunidade/mobile-layout-contract.css');
check(/@media \(max-width: 1023px\) \{\s*body\[data-page="comunidade"\]\.communities-page-shell \.communities-discovery-v2 :is\(\.community-open-button, \.community-card-v2__button\)\.doke-btn \{\s*min-block-size: 44px;/.test(discovery.replace(/\r\n/g, '\n')), 'o botão Abrir e os botões dos cartões têm 44px de altura abaixo de 1024px');
const tag = (html.match(/comunidade-foundation\.css\?v=([\w-]+)/) || [])[1];
check(Boolean(tag) && read('assets/js/core/app.js').includes(tag) && read('assets/css/pages/comunidade-foundation.css').includes(tag), 'cadeia de versões da comunidade desencontrada');

if (failures.length) {
  console.error('Community room mobile contract: FAILED');
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}
console.log('Community room mobile contract: OK');
