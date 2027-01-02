/* Pessoa banida: a sala não oferece "Participar", explica o motivo e não pergunta nada por quem é visitante.
   O servidor continua sendo quem impede a entrada. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const html = read('comunidade.html');
const js = read('assets/js/pages/comunidade.js');
const repo = read('assets/js/repositories/community-server-repository.js');
const migration = read('supabase/migrations/20261218150000_community_my_ban.sql');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

check(/call\('my_community_ban', \{ p_community_id: communityId \}\)/.test(repo), 'a tela pergunta ao servidor só sobre a própria pessoa');
check(/data-community-room-banned hidden>Você foi banido desta comunidade/.test(html), 'existe o aviso de banimento, escondido por padrão');
check(/!item\.is_member && state\.viewer \? repository\.myBan\(id\)\.catch\(\(\) => false\) : false/.test(js), 'só pergunta por quem está logado e não é membro, e a sala abre mesmo se falhar');
check(/\[data-community-room-join\]'\)\.hidden = mine \|\| state\.banned/.test(js), 'banido não vê o botão Participar');
check(/\[data-community-room-banned\]'\)\.hidden = !state\.banned/.test(js), 'o aviso acompanha o estado');
check(/DOKE_COMMUNITY_BANNED[^\n]*Você foi banido desta comunidade\./.test(js), 'entrar por código explica o banimento');
check(/revoke all on function public\.my_community_ban\(uuid\) from public, anon/.test(migration), 'visitante não executa a função');
check(/private\.is_community_banned\(p_community_id, auth\.uid\(\)\)/.test(migration), 'a função responde só sobre quem chama');

if (failures.length) {
  console.error('Community banned state contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community banned state contract: OK');
