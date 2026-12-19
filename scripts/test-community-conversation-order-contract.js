// Publicações em ordem de conversa: antigas em cima, recentes embaixo, e a sala abre no fim.
const fs = require('fs');
const path = require('path');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const js = read('assets/js/pages/comunidade.js');
const html = read('comunidade.html');
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); };

check(/filter\(\(row\) => !row\.pinned\)\.reverse\(\)/.test(js), 'as recentes descem, com as fixadas no topo');
check(/screenOrder\(rows\)\.map/.test(js), 'a lista pinta na ordem da tela');
check(/paintPosts\(data\.posts, data\.item, \{ toEnd: true \}\)/.test(js), 'a sala abre no fim');
check(html.indexOf('data-community-room-posts-more') < html.indexOf('data-community-room-posts>'), '"mais antigas" fica acima da lista');

if (failures.length) {
  console.error('Community conversation order contract: FAILED\n- ' + failures.join('\n- '));
  process.exit(1);
}
console.log('Community conversation order contract: OK');

// A foto abre na própria tela, pelo mesmo visualizador do Mensagens.
const lightbox = read('assets/js/components/media-lightbox.js');
if (!lightbox.includes('.community-room__image img') || !html.includes('components/media-lightbox.js') || !read('assets/css/pages/comunidade-foundation.css').includes('components/media-lightbox.css')) {
  console.error('Community image viewer contract: FAILED');
  process.exit(1);
}
