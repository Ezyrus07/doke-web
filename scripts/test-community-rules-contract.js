/* Regras da comunidade: a sala Regras sai do "em breve", lê e grava só pelas funções do servidor, e a tela
   mostra o editor apenas a quem pode (dono e moderador); o servidor continua sendo quem decide. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const html = read('comunidade.html');
const js = read('assets/js/pages/comunidade.js');
const repo = read('assets/js/repositories/community-server-repository.js');
const css = read('assets/css/pages/comunidade/room.css');
const app = read('assets/js/core/app.js');
const foundation = read('assets/css/pages/comunidade-foundation.css');
const migration = read('supabase/migrations/20261218110000_community_rules.sql');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

// Menu lateral: Regras abre; Eventos continua "em breve" (área futura que não se remove).
check(/data-community-sidebar-rules type="button"><span aria-hidden="true">#<\/span>Regras<\/button>/.test(html), 'a sala Regras está ativa no menu lateral');
check(/disabled type="button"><span aria-hidden="true">#<\/span>Eventos<small>em breve<\/small>/.test(html), 'Eventos continua "em breve"');
check(/data-community-open-rules/.test(html), 'celular e tablet chegam nas regras pelos detalhes');
check(/data-community-rules-edit[^>]*hidden/.test(html), 'o botão Editar regras nasce escondido e só aparece a quem pode');
check(/maxlength="80"/.test(js + html) && /maxlength="500"/.test(js), 'os campos respeitam 80 letras no título e 500 no texto');

// Repositório: só funções do servidor.
check(/call\('list_community_rules', \{ p_community_id: communityId \}\)/.test(repo), 'ler regras passa por list_community_rules');
check(/call\('save_community_rules', \{ p_community_id: communityId, p_rules: list \}\)/.test(repo), 'gravar regras passa por save_community_rules');
check(/rules, saveRules/.test(repo), 'o repositório exporta rules e saveRules');
check(!/from\('community_rules'\)/.test(repo + js), 'nenhum acesso direto à tabela community_rules');

// Tela.
check(/canEditRules = \(\) => can\('manage_rules'\)/.test(js), 'só quem tem a permissão de regras vê o editor (dono, moderador ou cargo)');
check(/const RULES_MAX = 15/.test(js) && /RULES_MAX = 15/.test(js), 'a tela limita a 15 regras');
check(/DOKE_COMMUNITY_INVALID_RULES/.test(js), 'o erro de regras inválidas tem mensagem em português');
check(/setRoomPane\('posts'\);\s*\n\s*paintRoom\(data\)/.test(js) && /page\.dataset\.communityView = 'list';\s*\n\s*setDetails\(false\);\s*\n\s*setRoomPane\('posts'\)/.test(js), 'abrir ou fechar a sala volta para as publicações');
check(!/localStorage/.test(js.slice(js.indexOf('Regras: todos que veem'), js.indexOf("find('[data-community-sidebar-back]')"))), 'as regras não usam o armazenamento do aparelho');
check(!/→|←/.test(html.slice(html.indexOf('data-community-room-rules'), html.indexOf('data-community-room-details'))), 'sem setas de texto nos botões');

// CSS.
const css2 = css.replace(/\/\*[\s\S]*?\*\//g, '');
check(/\.community-room:is\(\[data-community-room-pane="rules"\], \[data-community-room-pane="channels"\], \[data-community-room-pane="roles"\], \[data-community-room-pane="reports"\], \[data-community-room-pane="log"\]\) \.community-room__main \{\s*display: none;/.test(css2), 'com as regras abertas a lista de publicações e a caixa de escrever saem');
check(/\.community-room__rules-link/.test(css2) && /@media \(min-width: 1024px\)[\s\S]*community-rules__back/.test(css2), 'Voltar e Ver regras só existem onde o menu de salas não aparece');
check(!/!important/.test(css2), 'sem !important');

// Banco: a migration da tela existe e fecha o acesso direto.
check(/enable row level security/.test(migration) && /revoke all on public\.community_rules from public, anon, authenticated/.test(migration), 'a tabela de regras fecha o acesso direto');

// Cadeia de versões das comunidades.
const chainHtml = html.split('\n').filter((line) => !line.includes('mobile-app-shell.js')).join('\n');
const tags = [...new Set([...chainHtml.matchAll(/20261217-comunidades-v\d+/g)].map((m) => m[0]).concat([...app.matchAll(/20261217-comunidades-v\d+/g)].map((m) => m[0]), [...foundation.matchAll(/20261217-comunidades-v\d+/g)].map((m) => m[0])))];
check(tags.length === 1, `a cadeia de versões da comunidade tem uma só marca (achei: ${tags.join(', ')})`);

if (failures.length) {
  console.error('Community rules contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community rules contract: OK');
