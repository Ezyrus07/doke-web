/* Categoria de serviço: a lista é a do anúncio, só o dono muda e o botão leva à busca filtrada. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/20261219130000_community_service_category.sql');
const js = read('assets/js/pages/comunidade.js');
const repo = read('assets/js/repositories/community-server-repository.js');
const html = read('comunidade.html');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

const values = (block) => [...block.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]);
const listing = values(read('anunciar-servico.html').split('name="category"')[1].split('</select>')[0]);
const selects = html.split('name="communityServiceCategory">').slice(1).map((part) => values(part.split('</select>')[0]));
check(listing.length > 0 && selects.length === 2, 'criar e editar têm o campo');
selects.forEach((list) => check(JSON.stringify(list) === JSON.stringify(listing), 'lista diferente da do anúncio'));
listing.forEach((name) => check(sql.includes(`'${name}'`), `banco não aceita ${name}`));
check(/where id = p_community_id and owner_id = uid;/.test(sql), 'só o dono muda');
['community_service_category', 'set_community_service_category'].forEach((name) => check(repo.includes(`call('${name}'`), `repositório sem ${name}`));
check(/resultados\.html\?category=\$\{encodeURIComponent\(item\.service_category\)\}/.test(js), 'botão leva à busca filtrada');
check(/serviceLink\.hidden = !item\.service_category;/.test(js), 'sem categoria não aparece');

// A busca só aplica categorias que conhece: todas as do anúncio precisam estar na lista dela.
const search = read('assets/js/pages/search-data.js').split('const catégories = [')[1].split(']')[0];
listing.forEach((name) => check(search.includes(`"${name}"`), `a busca não conhece ${name}`));

if (failures.length) {
  console.error('Community service category contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community service category contract: OK');
