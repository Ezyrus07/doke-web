/* Capa da comunidade: o arquivo fica num bucket privado, só o dono envia, o banco confere a pasta,
   a tela valida tipo e tamanho antes de enviar e nada de chave secreta vai para o navegador. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const migration = read('supabase/migrations/20261218100000_community_cover.sql');
const dbTest = read('supabase/tests/054_community_cover_validation.sql');
const repository = read('assets/js/repositories/community-server-repository.js');
const page = read('assets/js/pages/comunidade.js');
const html = read('comunidade.html');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

// Banco: bucket privado com tipo e tamanho limitados.
check(/insert into storage\.buckets[\s\S]*'community-covers', 'community-covers', false, 5242880/.test(migration), 'bucket community-covers precisa ser privado e limitado a 5 MB');
check(/allowed_mime_types[\s\S]*image\/jpeg[\s\S]*image\/png[\s\S]*image\/webp/.test(migration), 'bucket aceita só JPG, PNG e WebP');
check(!/'community-covers', 'community-covers', true/.test(migration), 'bucket não pode ser público');

// Banco: quem lê, quem envia e apaga. Sem política de troca no lugar.
['community_covers_read_public', 'community_covers_read_member', 'community_covers_upload', 'community_covers_delete']
  .forEach((name) => check(migration.includes(`create policy ${name} on storage.objects`), `migração sem a política ${name}`));
check(!/create policy[^;]*on storage\.objects\s+for update/i.test(migration), 'sem política de UPDATE no storage');
check(/community_covers_read_public[\s\S]*?to anon, authenticated[\s\S]*?visibility = 'public'/.test(migration), 'visitante só lê capa de comunidade pública');
const owner = read('supabase/migrations/20261218100200_community_cover_owner_only.sql');
check(/owner_id = auth\.uid\(\)/.test(owner) && /owner_id = uid/.test(owner) && !/is_community_owner_or_staff/.test(owner.replace(/^--.*$/gm, '')), 'a capa é só do dono: nem a função das políticas nem set_community_cover aceitam a moderação da plataforma');
check(/community_covers_upload[\s\S]*?can_manage_community_cover/.test(migration) && /community_covers_delete[\s\S]*?can_manage_community_cover/.test(migration), 'enviar e apagar passam por can_manage_community_cover');
check(/p_folder ~ '\^\[0-9a-f\]\{8\}/.test(migration), 'a pasta é validada como uuid antes do cast');

// Banco: função e coluna.
check(/cover_path ~ \('\^' \|\| id::text/.test(migration), 'a coluna só aceita arquivo da própria comunidade');
check(/function public\.set_community_cover\(p_community_id uuid, p_path text\)/.test(migration), 'migração sem set_community_cover');
check(/revoke all on function public\.set_community_cover\(uuid, text\) from public, anon/.test(migration), 'set_community_cover fechada para visitante');
['DOKE_AUTH_REQUIRED', 'DOKE_COMMUNITY_NOT_ALLOWED', 'DOKE_COMMUNITY_INVALID_COVER'].forEach((code) => check(migration.includes(code), `migração não levanta ${code}`));
check(/storage\.objects o where o\.bucket_id = 'community-covers' and o\.name = p_path/.test(migration), 'a função confere que o arquivo existe');
check(/cover_path text\s*\)\s*language sql/.test(migration) || /my_role text, cover_path text/.test(migration), 'list_communities devolve cover_path');
check(/grant execute on function public\.list_communities\(text, text, text, uuid, int, int\) to anon, authenticated/.test(migration), 'list_communities continua aberta a visitantes');

// Teste do banco: sucesso, erro e sem permissão.
['membro enviou capa', 'membro gravou capa', 'capa de outra pasta aceita', 'arquivo inexistente aceito', 'update direto aceitou pasta alheia',
  'visitante viu capa de comunidade privada', 'estranho viu capa de comunidade privada', 'remover nao devolveu o caminho antigo', 'dono enviou na pasta alheia']
  .forEach((phrase) => check(dbTest.includes(phrase), `teste do banco sem o caso: ${phrase}`));

// Correção do defeito achado pelo teste 054: o nome do arquivo precisa ser qualificado dentro da subconsulta.
const fix = read('supabase/migrations/20261218100100_community_cover_policy_name_fix.sql');
check(/foldername\(objects\.name\)/.test(fix) && !/foldername\(name\)/.test(fix), 'a migração de correção qualifica objects.name nas políticas de leitura');
check(/drop policy community_covers_read_public/.test(fix) && /drop policy community_covers_read_member/.test(fix), 'a correção recria as duas políticas de leitura');

// Repositório: valida antes de enviar, assina em lote, limpa o arquivo se o banco recusar, sem chave secreta.
check(/COVER_TYPES = \['image\/jpeg', 'image\/png', 'image\/webp'\]/.test(repository) && /COVER_TYPES\.includes\(file\.type\)/.test(repository), 'repositório valida o tipo');
check(/5 \* 1024 \* 1024/.test(repository), 'repositório valida o tamanho');
check(/createSignedUrls\(paths, SIGNED_URL_SECONDS\)/.test(repository), 'capas assinadas em um pedido só');
check(/set_community_cover/.test(repository) && /bucket\.remove\(\[path\]\)/.test(repository), 'arquivo novo é apagado se o banco recusar');
check(/bucket\.remove\(\[previous\]\)/.test(repository), 'arquivo antigo é apagado depois da troca');
check(!/service_role|SERVICE_ROLE/.test(repository + page), 'nenhuma chave secreta no navegador');

// Tela: campo no editor, validação antes de salvar, erro explicado, capa nos três lugares.
['data-community-cover-input', 'data-community-cover-remove', 'data-community-sidebar-cover'].forEach((hook) => check(html.includes(hook), `comunidade.html sem ${hook}`));
check(/accept="image\/jpeg,image\/png,image\/webp"/.test(html), 'campo aceita só os três tipos');
check(/repository\.coverProblem\(file\)/.test(page) && /repository\.setCover\(/.test(page), 'a tela valida e envia pelo repositório');
check(/DOKE_COMMUNITY_INVALID_COVER/.test(page), 'recusa de capa vira frase clara');
check((page.match(/coverImage\(item\)/g) || []).length === 2 && /cover_url/.test(page), 'capa aparece nos cartões');
check(/escapeHtml\(item\.cover_url\)/.test(page), 'link da capa passa por escapeHtml');
check(/URL\.revokeObjectURL/.test(page), 'prévia local é liberada');
check(/setCover\(state\.room\.id, null\)[\s\S]{0,200}repository\.remove\(state\.room\.id\)/.test(page), 'a capa é removida antes de excluir a comunidade, para não deixar arquivo órfão');

// Cadeia de versões: HTML, app.js e CSS apontam para a mesma etiqueta.
const tag = (html.match(/comunidade-foundation\.css\?v=([\w-]+)/) || [])[1];
check(Boolean(tag) && read('assets/js/core/app.js').includes(tag) && read('assets/css/pages/comunidade-foundation.css').includes(tag), 'cadeia de versões da comunidade desencontrada');

if (failures.length) {
  console.error('Community cover contract: FAILED');
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}
console.log('Community cover contract: OK');
