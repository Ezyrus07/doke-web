/* Carregando, erro e vazio da sala: falha de leitura nunca vira "não há nada", e editar regras exige tê-las lido
   (um editor aberto vazio apagaria as regras ao salvar). */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const js = read('assets/js/pages/comunidade.js');
const html = read('comunidade.html');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

for (const area of ['posts', 'rules', 'reports', 'roles']) {
  check(html.includes(`data-community-load="${area}" hidden`), `a área ${area} tem lugar para carregando e erro`);
  check(new RegExp(`\\n    ${area}: \\(\\) =>`).test(js), `a área ${area} sabe tentar de novo`);
}
check(/rulesEditButton\.hidden = !rulesLoaded \|\| !canEditRules\(\)/.test(js), 'editar regras só depois de lê-las');
check(/rulesEmpty\.hidden = !rulesLoaded \|\| /.test(js), '"ainda não há regras" só depois de ler');
check(/reportsEmpty\.hidden = state\.reportsFailed \|\| /.test(js), 'falha nas denúncias não diz "nenhuma"');
check(/roleNewForm\.hidden = state\.rolesFailed/.test(js), 'falha nos cargos não oferece criar outro');
check(/paintPosts\(\[\], room\);[\s\S]{0,200}showLoad\('posts', 'loading'\)/.test(js), 'trocar de canal tira as publicações do canal anterior');
check(/showLoad\('posts', 'error'/.test(js), 'falha no canal aparece na própria área');
check(/Entre na comunidade para publicar\./.test(js) && /Só quem cuida da comunidade publica neste canal\./.test(js), 'a sala vazia só convida quem pode publicar');

if (failures.length) {
  console.error('Community load states contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community load states contract: OK');
