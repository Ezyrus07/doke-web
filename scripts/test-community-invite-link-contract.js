/* Link de convite: preenche o código e deixa a pessoa decidir; a entrada continua sendo a função do servidor. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const js = read('assets/js/pages/comunidade.js');
const html = read('comunidade.html');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

check(/#convite=\$\{encodeURIComponent\(code\)\}/.test(js), 'o código vai depois do #, fora do que o servidor registra');
check(/window\.history\.replaceState\(window\.history\.state, '', `\$\{window\.location\.pathname\}\$\{window\.location\.search\}`\)/.test(js), 'o código sai da barra de endereço');
const open = js.slice(js.indexOf('function openInvite()'), js.indexOf("codeModal?.addEventListener('close'"));
check(open && !/joinByCode/.test(open), 'abrir o link não entra sozinho na comunidade');
check(/const id = await repository\.joinByCode\(code\);[\s\S]{0,90}forgetInvite\(\);/.test(js), 'depois de entrar, o convite é esquecido');
check(/if \(state\.viewer\) forgetInvite\(\);/.test(js), 'sem login, o convite espera a pessoa entrar');
check(/data-community-room-link-copy/.test(html), 'botão de copiar o link');

if (failures.length) {
  console.error('Community invite link contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community invite link contract: OK');
