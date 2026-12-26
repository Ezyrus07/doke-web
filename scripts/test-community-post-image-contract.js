/* Imagem na publicação: arquivo na pasta de quem publica, visível só para quem vê a publicação. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/20261218190000_community_post_image.sql');
const js = read('assets/js/pages/comunidade.js');
const repository = read('assets/js/repositories/community-server-repository.js');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

check(/'community-post-images', 'community-post-images', false, 5242880/.test(sql), 'bucket privado, até 5 MB');
check(!/storage\.foldername\(name\)/.test(sql), 'nas políticas, "name" é sempre o do arquivo (objects.name)');
check(/exists \(select 1 from public\.community_posts p where p\.image_path = objects\.name\)/.test(sql), 'quem não vê a publicação não vê a imagem');
check(/community_posts_image_own_folder/.test(sql) && /create trigger community_post_image before insert/.test(sql), 'a publicação só aceita arquivo próprio que existe');
check(!/for update to authenticated[\s\S]{0,200}community-post-images/.test(sql), 'ninguém troca um arquivo enviado');
check(/if \(error\) \{\s*if \(path\) await bucket\.remove\(\[path\]\)/.test(repository), 'publicação recusada não deixa arquivo');
check(/if \(imagePath && data\?\.length\)/.test(repository), 'a imagem só é apagada se a publicação foi apagada');
check(/repository\.coverProblem\(file\)/.test(js), 'a tela recusa formato ou tamanho errado antes de enviar');
check(/if \(state\.room\?\.id !== data\.item\.id\) \{ setDraftImage\(null\);/.test(js), 'a imagem escolhida não vai para outra comunidade');
check(/\$\{postImageHtml\(row\)\}[\s\S]*community-reports__reason|community-reports__post[^\n]*\n\s*\$\{postImageHtml\(row\)\}/.test(js), 'quem decide a denúncia vê a imagem');

if (failures.length) {
  console.error('Community post image contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community post image contract: OK');
