/* Cargos da comunidade: o servidor decide o que cada cargo pode; a tela só mostra os botões que a pessoa pode usar,
   e só o dono cria, edita, exclui e dá cargos. Nada é gravado direto nas tabelas. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const html = read('comunidade.html');
const js = read('assets/js/pages/comunidade.js');
const repo = read('assets/js/repositories/community-server-repository.js');
const css = read('assets/css/pages/comunidade/room.css').replace(/\/\*[\s\S]*?\*\//g, '');
const migration = read('supabase/migrations/20261218130000_community_roles.sql');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

// Repositório: só funções do servidor.
for (const fn of ['my_community_permissions', 'list_community_roles', 'create_community_role', 'update_community_role', 'delete_community_role', 'assign_community_role']) {
  check(new RegExp(`call\\('${fn}'`).test(repo), `${fn} passa pelo servidor`);
}
check(!/from\('community_roles'\)|from\('community_member_roles'\)/.test(repo + js), 'nenhum acesso direto às tabelas de cargos');

// HTML: o que é só do dono nasce escondido; o seletor é o padrão do site.
check(/data-community-open-roles hidden/.test(html), 'Gerenciar cargos nasce escondido e só aparece ao dono');
check(/data-community-manage-cargo-field hidden/.test(html) && /<div data-community-manage-cargo>/.test(html), 'os cargos do membro são caixas e nascem escondidas');
check(/maxlength="24"/.test(html), 'o nome do cargo tem no máximo 24 letras');
check(!/→|←/.test(html.slice(html.indexOf('data-community-room-roles'), html.indexOf('data-community-room-details'))), 'sem setas de texto nos botões');

// Tela: permissões vêm do servidor, e a falta delas esconde o botão.
check(/const ALL_PERMISSIONS = \['manage_channels', 'manage_rules', 'moderate_posts', 'manage_members', 'post_read_only'\]/.test(js), 'a tela conhece as cinco permissões do servidor');
check(/repository\.myPermissions\(id\)\.catch\(\(\) => \(leader \? ALL_PERMISSIONS : \[\]\)\)/.test(js), 'se a leitura das permissões falhar, só dono e moderador seguem com todas');
check(/canEditRules = \(\) => can\('manage_rules'\)/.test(js), 'regras dependem de manage_rules');
check(/canModerate = can\('moderate_posts'\)/.test(js) && /can\('moderate_posts'\)\) \? '<button class="doke-btn doke-btn--link" data-community-comment-remove/.test(js), 'fixar e apagar dependem de moderate_posts');
check(/permissions\.includes\('manage_members'\) \? repository\.bans/.test(js), 'banidos só são lidos por quem gerencia membros');
check(/can\('manage_members'\)/.test(js) && /row\.role === 'member' && \(viewerRole === 'moderator' \|\| can\('manage_members'\)\)/.test(js), 'quem tem cargo só gerencia membros comuns');
check(/drawerRolesButton\.hidden = !isOwner/.test(js) && /cargoField\.hidden = !\(state\.room\.my_role === 'owner'/.test(js), 'só o dono cria cargos e dá cargos');
check(/const ROLES_MAX = 10/.test(js), 'a tela limita a 10 cargos');
check(/DokeDialog\?\.confirm\([^)]*só perde o cargo/.test(js), 'excluir cargo pede confirmação e explica que a pessoa fica na comunidade');
check(/DOKE_COMMUNITY_ROLE_LIMIT[\s\S]*DOKE_COMMUNITY_CODE_INVALID/.test(js), 'os erros de cargo vêm antes das mensagens genéricas (54000 se repete)');
check(/DOKE_COMMUNITY_ROLE_EXISTS/.test(js) && /DOKE_COMMUNITY_INVALID_ROLE_DATA/.test(js), 'cada erro de cargo tem mensagem em português');
// Única exceção: lembrar que o aviso do próximo evento foi fechado hoje.
check(!/localStorage/.test(js.slice(js.indexOf('Cargos: só o dono'), js.indexOf('function setRoomPane')).replace(/window\.localStorage\.(getItem|setItem)\(dismissKey\b/g, '')), 'cargos não usam o armazenamento do aparelho');

// CSS.
check(/community-room__roles/.test(css) && /data-community-room-pane="roles"/.test(css), 'o painel de cargos ocupa o lugar das publicações');
check(!/!important/.test(css), 'sem !important');

// Banco.
check(/enable row level security/.test(migration) && /revoke all on public\.community_roles from public, anon, authenticated/.test(migration) && /revoke all on public\.community_member_roles from public, anon, authenticated/.test(migration), 'as tabelas de cargos fecham o acesso direto');
check(/is_community_owner_or_staff/.test(migration.slice(migration.indexOf('create function public.create_community_role'), migration.indexOf('create function public.update_community_role'))), 'só dono e equipe criam cargos');
check(/cm\.role = 'member' and u\.status = 'active'/.test(migration), 'cargo só vale para membro comum com conta ativa');
check(/delete from public\.community_member_roles[\s\S]*p_role = 'moderator'|p_role = 'moderator' then\s*delete from public\.community_member_roles/.test(migration), 'virar moderador tira o cargo');
check(!/grant execute on function private\.is_community_owner_or_staff/.test(migration), 'a regra de dono continua fora do alcance direto');

if (failures.length) {
  console.error('Community roles contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community roles contract: OK');
