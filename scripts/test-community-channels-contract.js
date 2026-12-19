/* Canais da comunidade: a tela lê e grava só pelas funções do servidor, mostra o canal padrão, avisa quando o canal é só leitura,
   e deixa criar, renomear, fechar e excluir canais apenas a quem gerencia. O servidor continua sendo quem decide. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const html = read('comunidade.html');
const js = read('assets/js/pages/comunidade.js');
const repo = read('assets/js/repositories/community-server-repository.js');
const css = read('assets/css/pages/comunidade/room.css').replace(/\/\*[\s\S]*?\*\//g, '');
const migration = read('supabase/migrations/20261218120000_community_channels.sql');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

// Repositório: só funções do servidor, e o canal viaja na leitura e na publicação.
check(/call\('list_community_channels', \{ p_community_id: communityId \}\)/.test(repo), 'ler canais passa por list_community_channels');
check(/call\('create_community_channel'/.test(repo) && /call\('update_community_channel'/.test(repo) && /call\('delete_community_channel'/.test(repo), 'criar, editar e excluir passam pelas funções do servidor');
check(/p_channel_id: channelId/.test(repo), 'as publicações são lidas por canal');
check(/channel_id: channelId/.test(repo), 'publicar manda o canal escolhido');
check(!/from\('community_channels'\)/.test(repo + js), 'nenhum acesso direto à tabela community_channels');

// HTML.
check(/data-community-sidebar-channels hidden/.test(html), 'Gerenciar canais nasce escondido e só aparece a quem pode');
check(/data-community-open-channels hidden/.test(html), 'celular e tablet gerenciam canais pelos detalhes, escondido por padrão');
check(/data-community-room-readonly hidden/.test(html), 'existe o aviso de canal só leitura');
check(/data-community-channel-new/.test(html) && /maxlength="30"/.test(html), 'o nome do canal tem no máximo 30 letras');
check(/data-community-open-events/.test(html), 'Eventos fica no painel da comunidade');
check(!/→|←/.test(html.slice(html.indexOf('data-community-room-channels'), html.indexOf('data-community-room-details'))), 'sem setas de texto nos botões');

// Tela.
check(/const CHANNELS_MAX = 10/.test(js), 'a tela limita a 10 canais');
check(/canManageChannels = \(\) => can\('manage_channels'\)/.test(js), 'gerenciar canais depende da permissão que o servidor devolve (dono, moderador, equipe ou cargo)');
check(/const locked = !!channel\?\.read_only && !can\('post_read_only'\)/.test(js) && /postForm\.hidden = !member \|\| locked/.test(js), 'em canal só leitura quem não gerencia não vê a caixa de escrever');
check(/repository\.posts\(id, null, channel\?\.id \|\| null,/.test(js), 'abrir a sala carrega as publicações do canal padrão');
check(/repository\.channels\(id\)\.catch\(\(\) => \[\]\)/.test(js), 'a sala ainda abre se a leitura dos canais falhar');
check(/DOKE_COMMUNITY_CHANNEL_LIMIT[\s\S]*DOKE_COMMUNITY_CODE_INVALID/.test(js), 'os erros de canal vêm antes das mensagens genéricas (54000 e 42501 se repetem)');
check(/DOKE_COMMUNITY_CHANNEL_EXISTS/.test(js) && /DOKE_COMMUNITY_CHANNEL_READ_ONLY/.test(js) && /DOKE_COMMUNITY_INVALID_CHANNEL/.test(js), 'cada erro de canal tem mensagem em português');
check(/DokeDialog\?\.confirm\([^)]*passam para o canal padrão/.test(js), 'excluir canal pede confirmação e explica o destino das publicações');
// Única exceção: lembrar que o aviso do próximo evento foi fechado hoje.
check(!/localStorage/.test(js.slice(js.indexOf('Canais: todos que veem'), js.indexOf('Regras: todos que veem') > js.indexOf('Canais: todos que veem') ? js.indexOf('Regras: todos que veem') : js.length).replace(/window\.localStorage\.(getItem|setItem)\(dismissKey\b/g, '')), 'canais não usam o armazenamento do aparelho');

// CSS.
check(/community-room__drawer-channels \{\s*display: none;/.test(css.slice(css.indexOf('community-room__drawer-channels h3')) ), 'a lista de canais dos detalhes só aparece abaixo de 1024px (depois da regra base)');
check(!/!important/.test(css), 'sem !important');

// Banco.
check(/enable row level security/.test(migration) && /revoke all on public\.community_channels from public, anon, authenticated/.test(migration), 'a tabela de canais fecha o acesso direto');
check(/DOKE_COMMUNITY_CHANNEL_READ_ONLY/.test(migration) && /is_community_manager/.test(migration), 'o servidor recusa publicar em canal só leitura para quem não gerencia');
check(/is_default and read_only/.test(migration), 'o canal padrão nunca fica só leitura');

if (failures.length) {
  console.error('Community channels contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community channels contract: OK');
