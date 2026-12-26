/* Moderação automática: só o dono configura; quem recusa o texto é o banco. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/20261219110000_community_filters.sql');
const js = read('assets/js/pages/comunidade.js');
const repo = read('assets/js/repositories/community-server-repository.js');
const html = read('comunidade.html');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

check(/enable row level security/.test(sql) && /revoke all on table public\.community_filters from anon, authenticated;/.test(sql), 'lista não é lida nem gravada direto');
check(/c\.owner_id = auth\.uid\(\)/.test(sql) && /where id = p_community_id and owner_id = uid/.test(sql), 'só o dono lê e muda');
check(/before insert or update of body, title on public\.community_posts/.test(sql) && /before insert on public\.community_post_comments/.test(sql), 'vale em publicação, edição e comentário');
check(/private\.community_can\(v_community, uid, 'moderate_posts'\) then return new;/.test(sql), 'quem modera não é afetado');
['BLOCKED_LINK', 'BLOCKED_WORD', 'INVALID_FILTER'].forEach((code) => check(js.includes(`DOKE_COMMUNITY_${code}`), `sem aviso para ${code}`));
check(/call\('get_community_filters'/.test(repo) && /call\('set_community_filters'/.test(repo), 'repositório lê e grava');
check(/my_role !== 'owner'\) return;/.test(js) && /<div data-community-filters hidden>/.test(html), 'o formulário só aparece para o dono');
check(/CHANNEL\|INVALID_POLL\|BLOCKED_/.test(js), 'publicar mostra o motivo da recusa');

if (failures.length) {
  console.error('Community filters contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community filters contract: OK');
