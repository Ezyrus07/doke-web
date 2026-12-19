/* Registro de moderação: gravado pelo banco, lido só por quem modera, sem escrita pelo cliente. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/20261219090000_community_mod_log.sql');
const js = read('assets/js/pages/comunidade.js');
const repo = read('assets/js/repositories/community-server-repository.js');
const html = read('comunidade.html');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

check(/enable row level security/.test(sql) && /revoke all on table public\.community_mod_log from anon, authenticated;/.test(sql), 'o cliente não lê nem escreve a tabela direto');
check(!/grant [^;]*on table public\.community_mod_log/.test(sql), 'nenhuma escrita liberada');
check(/community_can\(p_community_id, auth\.uid\(\), 'moderate_posts'\)[\s\S]{0,120}'manage_members'/.test(sql), 'só quem modera lê');
check(/revoke all on function public\.list_community_mod_log\(uuid\) from public, anon;/.test(sql), 'visitante não lê o registro');

// Cada ação que o banco grava precisa de texto na tela.
const recorded = [...new Set(sql.match(/'(post|comment|report|member|moderator|ownership|cargo)_[a-z]+'/g))].map((item) => item.slice(1, -1));
recorded.forEach((action) => check(new RegExp(`\\n    ${action}: `).test(js), `sem texto para ${action}`));
check(recorded.length === 12, `ações gravadas: ${recorded.length}`);

check(/call\('list_community_mod_log'/.test(repo), 'repositório lê o registro');
check(/showLoad\('log', 'error'/.test(js) && /log: \(\) => loadLog\(\)/.test(js), 'falha mostra erro e permite tentar de novo');
const css = read('assets/css/pages/comunidade/room.css');
check(/:is\([^)]*\.community-room__log\b[^)]*\) \{\s*display: none;/.test(css), 'a sala fica escondida até ser aberta');
check(/logManageItem\.hidden = !seesLog;/.test(js) && /data-community-log-manage-item hidden/.test(html), 'a sala só aparece para quem modera');

if (failures.length) {
  console.error('Community mod log contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community mod log contract: OK');
