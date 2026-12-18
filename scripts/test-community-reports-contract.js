/* Denúncias para quem modera a comunidade: a tela lê e decide só pelas funções do servidor, só aparece a quem pode moderar,
   pede confirmação para ocultar e nunca mostra quem denunciou. O servidor continua sendo quem decide. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const html = read('comunidade.html');
const js = read('assets/js/pages/comunidade.js');
const repo = read('assets/js/repositories/community-server-repository.js');
const css = read('assets/css/pages/comunidade/room.css').replace(/\/\*[\s\S]*?\*\//g, '');
const migration = read('supabase/migrations/20261218140000_community_report_manager.sql');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

check(/call\('list_community_reports', \{ p_community_id: communityId \}\)/.test(repo), 'a fila vem de list_community_reports');
check(/call\('resolve_community_report', \{ p_report_id: reportId, p_hide: hide \}\)/.test(repo), 'a decisão passa por resolve_community_report');
check(!/from\('reports'\)/.test(repo + js), 'nenhum acesso direto à tabela reports');

check(/data-community-reports-manage-item hidden/.test(html) && /data-community-open-reports hidden/.test(html), 'Denúncias nasce escondido e só aparece a quem pode moderar');
check(/data-community-reports-empty hidden/.test(html), 'existe o aviso de fila vazia');
check(!/→|←/.test(html.slice(html.indexOf('data-community-room-reports'), html.indexOf('data-community-room-details'))), 'sem setas de texto nos botões');

check(/permissions\.includes\('moderate_posts'\) \? repository\.reports\(id\)\.catch\(\(\) => \[\]\) : \[\]/.test(js), 'só quem pode moderar pede a fila, e a sala abre mesmo se ela falhar');
check(/const moderator = can\('moderate_posts'\)[\s\S]{0,80}reportsManageItem\.hidden = !moderator/.test(js), 'o menu depende da permissão que o servidor devolve');
check(/DokeDialog\?\.confirm\([^)]*Ocultar esta publicação\?/.test(js) && /danger: true/.test(js.slice(js.indexOf('Ocultar esta publicação?'), js.indexOf('Ocultar esta publicação?') + 200)), 'ocultar pede confirmação');
check(/repository\.resolveReport\(row\.dataset\.reportId, hide\)/.test(js), 'ocultar e ignorar usam a mesma chamada do servidor');
check(!/reporter/.test(js.slice(js.indexOf('Denúncias: quem pode moderar'), js.indexOf('Cargos: só o dono'))), 'a tela não trata quem denunciou');
check(!/localStorage/.test(js.slice(js.indexOf('Denúncias: quem pode moderar'), js.indexOf('Cargos: só o dono'))), 'denúncias não usam o armazenamento do aparelho');

check(/community-room__reports/.test(css) && /data-community-room-pane="reports"/.test(css), 'o painel de denúncias ocupa o lugar das publicações');
check(!/!important/.test(css), 'sem !important');

check(/private\.community_can\(p_community_id, auth\.uid\(\), 'moderate_posts'\)/.test(migration) && /private\.community_can\(v_community, uid, 'moderate_posts'\)/.test(migration), 'o servidor exige a permissão de moderar nas duas funções');
check(/revoke all on function public\.list_community_reports\(uuid\) from public, anon/.test(migration) && /revoke all on function public\.resolve_community_report\(uuid, boolean\) from public, anon/.test(migration), 'visitante não executa as funções');
check(!/reporter_id/.test(migration.slice(migration.indexOf('create function public.list_community_reports'), migration.indexOf('create function public.resolve_community_report'))), 'a fila não devolve quem denunciou');

if (failures.length) {
  console.error('Community reports contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community reports contract: OK');
