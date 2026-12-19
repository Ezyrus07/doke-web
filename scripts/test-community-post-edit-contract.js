/* Editar a própria publicação: o banco decide quem pode e carimba "editada"; a tela só oferece ao autor. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/20261218170000_community_post_edit.sql');
const js = read('assets/js/pages/comunidade.js');
const repository = read('assets/js/repositories/community-server-repository.js');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

check(/create trigger community_post_edit before update of body/.test(sql), 'o servidor carimba a edição');
check(/private\.community_can\(new\.community_id, auth\.uid\(\), 'post_read_only'\)/.test(sql), 'canal só leitura barra a edição de quem não publica nele');
check(!/grant update \([^)]*edited_at/.test(sql), 'o cliente não escreve a marca');
check(/revoke all on function private\.mark_post_edited\(\) from public, anon, authenticated/.test(sql), 'a função do gatilho não é executável pelo cliente');
check(/\.update\(\{ body: [^}]+\}\)\.eq\('id', postId\)\.select\('id'\)/.test(repository) && /DOKE_COMMUNITY_EDIT_NOT_ALLOWED/.test(repository), 'edição recusada em silêncio pela política vira erro');
check(/row\.author_id === state\.viewer && !!item\.is_member/.test(js), '"Editar" só aparece para o autor que ainda é membro');
check(/row\.edited_at \? '<span class="community-room__edited">editada<\/span>'/.test(js), 'a publicação editada mostra a marca');

if (failures.length) {
  console.error('Community post edit contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community post edit contract: OK');
