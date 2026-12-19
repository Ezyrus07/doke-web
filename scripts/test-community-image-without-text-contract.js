// Publicação só com imagem: a tela libera o envio e o banco só aceita texto vazio com imagem e sem enquete.
const fs = require('fs');
const path = require('path');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const js = read('assets/js/pages/comunidade.js');
const sql = read('supabase/migrations/20261219140000_community_image_without_text.sql');
const dbTest = read('supabase/tests/074_community_image_without_text_validation.sql');
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); };

check(/const canPublish = \(body\) => Boolean\(body\) \|\| Boolean\(draftImage && pollDraft\.hidden\);/.test(js), 'imagem sem enquete libera o envio sem texto');
check(/if \(!canPublish\(body\)\)/.test(js), 'o envio usa a mesma regra do botão');
check(/image_path is not null and poll_options is null/.test(sql), 'o banco exige imagem e nenhuma enquete para texto vazio');
check(/aceitou publicacao vazia/.test(dbTest) && /quem nao e membro publicou/.test(dbTest), 'o teste do banco cobre vazio e quem não é membro');

if (failures.length) {
  console.error('Community image without text contract: FAILED\n- ' + failures.join('\n- '));
  process.exit(1);
}
console.log('Community image without text contract: OK');
