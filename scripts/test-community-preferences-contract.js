/* Fixar e silenciar: preferência só de quem está logado; silenciar não esconde moderação. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/20261218230000_community_preferences.sql');
const js = read('assets/js/pages/comunidade.js');
const repository = read('assets/js/repositories/community-server-repository.js');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

check(/where community_id = p_community_id and user_id = uid;/.test(sql), 'cada um muda só a própria preferência');
check(/revoke all on function public\.set_community_preference\(uuid, boolean, boolean\) from public, anon/.test(sql), 'visitante não chama');
check(/when \(new\.type in \('community_comment', 'community_reply', 'community_mention'\)\)/.test(sql), 'só os avisos de conversa são calados');
check(/order by mine\.pinned_at desc nulls last, c\.created_at desc/.test(sql), 'fixadas sobem na lista');
check(/publish, vote, setPreference, /.test(repository), 'o repositório expõe a preferência');
check(/pinButton\.hidden = !mine;/.test(js) && /muteButton\.hidden = !mine;/.test(js), 'só membro vê os botões');

if (failures.length) {
  console.error('Community preferences contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community preferences contract: OK');
