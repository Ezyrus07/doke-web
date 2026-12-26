/* Enquetes: o banco conta e decide quem vota; a tela só pede. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/20261219100000_community_polls.sql');
const js = read('assets/js/pages/comunidade.js');
const repo = read('assets/js/repositories/community-server-repository.js');
const html = read('comunidade.html');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

check(/enable row level security/.test(sql) && /revoke all on table public\.community_poll_votes from anon, authenticated;/.test(sql), 'voto não é lido nem gravado direto');
check(/revoke all on function public\.vote_community_poll\(uuid, smallint\) from public, anon;/.test(sql) && /private\.is_community_member\(v_community, uid\)/.test(sql), 'só membro logado vota');
check(!/grant update \([^)]*poll_options/.test(sql), 'opções não mudam depois de publicadas');
check(/DOKE_COMMUNITY_POLL_LOCKED/.test(sql) && /DOKE_COMMUNITY_POLL_LOCKED/.test(js), 'pergunta travada com voto, com aviso');
check(/DOKE_COMMUNITY_INVALID_POLL/.test(js), 'opções inválidas têm aviso');
check(/call\('vote_community_poll'/.test(repo) && /poll_options: pollOptions/.test(repo), 'repositório publica e vota');
check(/escapeHtml\(label\)/.test(js), 'texto da opção é escapado');
check(/item\.is_member \? '' : ' disabled'/.test(js), 'quem não é membro não aciona o voto');
check((html.match(/data-community-poll-input/g) || []).length === 4, 'até quatro opções');

if (failures.length) {
  console.error('Community polls contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community polls contract: OK');
