/* Comunidades no servidor: a página não guarda nada no aparelho, fala só com as funções do banco,
   explica cada recusa e não deixa botão que parece funcionar e falha. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const page = read('assets/js/pages/comunidade.js');
const repository = read('assets/js/repositories/community-server-repository.js');
const html = read('comunidade.html');
const migration = read('supabase/migrations/20261217120000_communities_server.sql');
const dbTest = read('supabase/tests/045_communities_server_validation.sql');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

// Sucesso: lista, criação, entrada, saída, membros e publicações passam pelo repositório do servidor.
['list_communities', 'create_community', 'join_community_by_code', 'list_community_members', 'list_community_posts'].forEach((name) => {
  check(repository.includes(`'${name}'`), `repositório sem a função ${name}`);
  check(migration.includes(`function public.${name}`), `migração sem a função ${name}`);
});
['joinOpen', 'leave', 'publish', 'removePost', 'inviteCode'].forEach((name) => check(repository.includes(`function ${name}`), `repositório sem ${name}`));
check(/DokeCommunityRepository/.test(page), 'a página usa o repositório do servidor');
check(html.indexOf('community-server-repository.js') > -1 && html.indexOf('community-server-repository.js') < html.indexOf('pages/comunidade.js'), 'repositório carrega antes do controlador');

// (O aviso de evento fechado hoje também fica no aparelho: é preferência de tela.)
// Nada de comunidade no aparelho: sem localStorage nem modelo local. A única exceção é o código de um convite
// aberto por link, guardado na aba até a pessoa entrar (sobrevive ao login).
check(!/localStorage|sessionStorage|communityDomain/.test(page.replace(/window\.sessionStorage\.(getItem|setItem|removeItem)\(INVITE_KEY\b/g, '').replace(/window\.localStorage\.(getItem|setItem)\(dismissKey\b/g, '')), 'a página não guarda comunidades no aparelho');
check(!/doke\.communit/.test(page), 'a página não usa chaves locais de comunidade');

// Erro: cada recusa do servidor vira uma frase clara e nada vaza por innerHTML sem escape.
['DOKE_COMMUNITY_CODE_INVALID', 'DOKE_COMMUNITY_LIMIT', 'DOKE_COMMUNITY_INVALID_NAME', 'DOKE_AUTH_REQUIRED'].forEach((code) => {
  check(page.includes(code), `erro ${code} sem mensagem`);
  check(migration.includes(code), `migração não levanta ${code}`);
});
check((page.match(/escapeHtml\(/g) || []).length >= 15, 'texto vindo do servidor passa por escapeHtml');
check(/Entre na sua conta/.test(page), 'visitante recebe orientação para entrar');

// Sem permissão: o banco recusa e o teste do banco cobre visitante, estranho e membro comum.
['create_community', 'join_community_by_code', 'community_invite_codes'].forEach((name) => check(dbTest.includes(name), `teste do banco não cobre ${name}`));
['set local role anon', 'privada aparece para quem nao entrou', 'membro apagou publicacao alheia', 'dono conseguiu sair da propria comunidade']
  .forEach((phrase) => check(dbTest.includes(phrase), `teste do banco sem o caso: ${phrase}`));
check(/alter table public\.community_invite_codes enable row level security|community_invite_codes enable row level security/.test(migration), 'código de convite com RLS');
check(!/grant (select|insert|update|delete)[^;]*community_invite_codes[^;]*to (anon|public)/i.test(migration), 'código de convite fechado para visitantes');

// Sem botão que parece funcionar e falha.
// O que ainda não existe fica desativado e explicado: todo botão "em breve" precisa estar disabled.
const soonButtons = html.match(/<button[^>]*>(?:(?!<\/button>)[\s\S])*em breve(?:(?!<\/button>)[\s\S])*<\/button>/gi) || [];
check(soonButtons.every((button) => /<button[^>]*\sdisabled[\s>]/.test(button)) && !/em breve/i.test(html.replace(/<button[\s\S]*?<\/button>/gi, '')), 'comunidade.html tem botão "em breve" que parece funcionar');
['data-community-create-form', 'data-community-code-modal-form', 'data-community-room', 'data-community-post-form'].forEach((hook) => check(html.includes(hook), `comunidade.html sem ${hook}`));

if (failures.length) {
  console.error('Community server contract: FAILED');
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}
console.log('Community server contract: OK');
