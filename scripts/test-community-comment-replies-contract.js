/* Respostas em comentários: um nível, decidido pelo servidor, com aviso a quem foi respondido. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/20261218180000_community_comment_replies.sql');
const js = read('assets/js/pages/comunidade.js');
const repository = read('assets/js/repositories/community-server-repository.js');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

check(/coalesce\(c\.parent_id, c\.id\)[\s\S]{0,120}c\.post_id = p_post_id/.test(sql), 'resposta fica no comentário principal da mesma publicação');
check(/private\.is_community_member\(v_community, uid\)/.test(sql), 'só membro comenta e responde');
check(/revoke all on function public\.add_community_comment\(uuid, text, uuid\) from public, anon;/.test(sql), 'visitante não comenta');
check(/references public\.community_post_comments\(id\) on delete cascade/.test(sql), 'apagar o comentário leva as respostas');
check(/v_author is not distinct from v_replied then return null/.test(sql), 'o autor respondido não recebe dois avisos');
check(/\.\.\.\(parentId \? \{ p_parent_id: parentId \} : \{\}\)/.test(repository), 'comentar sem responder chama a função como antes');
check(/addComment\(postId, body, form\.dataset\.parentId \|\| null\)/.test(js), 'a resposta envia o comentário de origem');
check(/As respostas deste comentário são apagadas junto\./.test(js), 'apagar com respostas pede confirmação');

if (failures.length) {
  console.error('Community comment replies contract: FAILED');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}
console.log('Community comment replies contract: OK');
