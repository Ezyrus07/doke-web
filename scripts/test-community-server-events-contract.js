/* Eventos: o banco decide quem cria, quem confirma e quem vê. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/20261219120000_community_events.sql');
const js = read('assets/js/pages/comunidade.js');
const repo = read('assets/js/repositories/community-server-repository.js');
const html = read('comunidade.html');
const css = read('assets/css/pages/comunidade/room.css');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

check(/revoke all on table public\.community_events, public\.community_event_attendees from anon, authenticated;/.test(sql), 'tabelas sem acesso direto');
check((sql.match(/community_can\((p_community_id|v_community), uid, 'moderate_posts'\)/g) || []).length === 2, 'só quem modera cria e exclui');
check(/private\.is_community_member\(v_community, uid\)/.test(sql), 'só membro confirma');
['INVALID_EVENT', 'EVENT_LIMIT', 'EVENT_GONE'].forEach((code) => check(js.includes(`DOKE_COMMUNITY_${code}`), `sem aviso para ${code}`));
['list_community_events', 'save_community_event', 'delete_community_event', 'attend_community_event'].forEach((name) => check(repo.includes(`call('${name}'`), `repositório sem ${name}`));
check(/escapeHtml\(row\.title\)/.test(js) && /escapeHtml\(row\.description\)/.test(js), 'texto do evento é escapado');
check(/window\.DokeDialog\?\.confirm\('O evento/.test(js), 'excluir pede confirmação');
check(/:is\([^)]*\.community-room__events[^)]*\) \{\s*display: none;/.test(css), 'a sala fica escondida até ser aberta');
check(!/em breve/.test(html.slice(html.indexOf('data-community-sidebar-events') - 200, html.indexOf('data-community-sidebar-events') + 200)), 'Eventos não diz mais "em breve"');

if (failures.length) {
  console.error('Community events contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community events contract: OK');
