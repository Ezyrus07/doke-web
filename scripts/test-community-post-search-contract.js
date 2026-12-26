/* Busca e ordem das publicações: o banco filtra e ordena; quem vê não muda. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/20261218210000_community_post_search.sql');
const js = read('assets/js/pages/comunidade.js');
const repository = read('assets/js/repositories/community-server-repository.js');
const html = read('comunidade.html');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

check(/c\.visibility = 'public' or private\.is_community_member\(c\.id, auth\.uid\(\)\)/.test(sql), 'a regra de quem vê continua');
check(/position\(w\.term in translate\(lower\(po\.body\)/.test(sql) && !/ilike|like '%'/.test(sql), 'o texto buscado não vira curinga');
check(/grant execute on function public\.list_community_posts\(uuid, int, timestamptz, uuid, text, text, int\) to anon, authenticated/.test(sql), 'permissões da função nova');
check(/\.\.\.\(search \? \{ p_search: search \} : \{\}\)/.test(repository), 'sem busca, o pedido é o de antes');
check(/data-community-room-search hidden/.test(html), 'a busca começa fechada');
check(/if \(state\.room\?\.id !== data\.item\.id\) \{ setDraftImage\(null\); closePostSearch\(\); \}/.test(js), 'a busca não passa de uma comunidade para outra');
check(/function openChannel\(channelId\) \{[\s\S]{0,120}closePostSearch\(\);/.test(js), 'trocar de canal limpa a busca');
check(/if \(token !== postsToken/.test(js), 'resposta atrasada não sobrescreve a busca nova');
check(/repository\.posts\(state\.room\.id, oldest\.created_at,/.test(js), 'mensagens antigas seguem a partir da mais antiga mostrada');

if (failures.length) {
  console.error('Community post search contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community post search contract: OK');
