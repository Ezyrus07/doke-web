/* Busca de membros: nome, @ ou cargo; só membros veem; a lista das menções não é trocada pelo filtro. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/20261218220000_community_member_search.sql');
const js = read('assets/js/pages/comunidade.js');
const repository = read('assets/js/repositories/community-server-repository.js');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

check(/and private\.is_community_member\(p_community_id, auth\.uid\(\)\)/.test(sql), 'só membros veem a lista');
check(/revoke all on function public\.list_community_members\(uuid, int, text\) from public, anon/.test(sql), 'visitante não chama');
check(!/ilike/.test(sql), 'o texto buscado não vira curinga');
check(/\.\.\.\(search \? \{ p_search: search \} : \{\}\)/.test(repository), 'sem busca, o pedido é o de antes');
check(/managed = state\.shownMembers\.find/.test(js), 'gerenciar funciona em quem apareceu pela busca');
check(!/const renderMembers[\s\S]{0,200}state\.members = /.test(js), 'filtrar não muda a lista usada nas menções');
check(/if \(token !== memberSearchToken \|\| state\.room\?\.id !== room\.id\) return;/.test(js), 'resposta atrasada é ignorada');

if (failures.length) {
  console.error('Community member search contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community member search contract: OK');
