// PDF e áudio: o banco restringe tipo, tamanho e quem envia; a tela usa o mesmo limite.
const fs = require('fs');
const path = require('path');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const sql = read('supabase/migrations/20261219160000_community_post_files.sql');
const dbTest = read('supabase/tests/076_community_post_files_validation.sql');
const repo = read('assets/js/repositories/community-server-repository.js');
const js = read('assets/js/pages/comunidade.js');
const html = read('comunidade.html');
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); };

check(/'community-post-files', 'community-post-files', false, 10485760/.test(sql), 'bucket privado de até 10 MB');
check(!/for update/i.test(sql), 'ninguém troca um arquivo');
check(repo.includes('10 * 1024 * 1024') && repo.includes('fileProblem(file)'), 'a tela recusa pelo mesmo limite');
['aceitou audio como pdf', 'aceitou anexo com enquete', 'quem nao e membro publicou', 'quem nao e membro leu o arquivo']
  .forEach((phrase) => check(dbTest.includes(phrase), `teste 076 sem o caso: ${phrase}`));
check(js.includes('stopRecording(false));') && html.includes('data-community-post-audio'), 'gravação para ao sair da página');
check(html.includes('components/chat-audio-player.js'), 'player do Mensagens carregado');

if (failures.length) {
  console.error('Community files contract: FAILED\n- ' + failures.join('\n- '));
  process.exit(1);
}
console.log('Community files contract: OK');
