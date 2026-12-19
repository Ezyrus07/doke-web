/* Moderação de comunidades: remover, banir, papéis e novo código passam só por funções do servidor,
   cada recusa tem frase clara e a tela só mostra o botão a quem pode usá-lo. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const page = read('assets/js/pages/comunidade.js');
const repository = read('assets/js/repositories/community-server-repository.js');
const html = read('comunidade.html');
const migration = read('supabase/migrations/20261217180000_communities_moderation.sql');
const dbTest = read('supabase/tests/046_communities_moderation_validation.sql');
const editMigration = read('supabase/migrations/20261217190000_communities_edit_delete.sql');
const editTest = read('supabase/tests/047_communities_edit_delete_validation.sql');
const reportMigration = read('supabase/migrations/20261217200000_communities_report_transfer.sql');
const reportTest = read('supabase/tests/048_communities_report_transfer_validation.sql');
const reviewMigration = read('supabase/migrations/20261217210000_community_report_review.sql');
const reviewTest = read('supabase/tests/049_community_report_review_validation.sql');
const adminReports = read('assets/js/pages/admin-publication-reports.js');
const socialMigration = read('supabase/migrations/20261217220000_community_comments_likes.sql');
const socialTest = read('supabase/tests/050_community_comments_likes_validation.sql');
const repositoryCode = read('assets/js/repositories/community-server-repository.js');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

// Sucesso: cada ação tem função no banco, chamada no repositório e botão na tela.
['remove_community_member', 'set_community_member_role', 'rotate_community_code', 'list_community_bans', 'unban_community_member'].forEach((name) => {
  check(migration.includes(`function public.${name}`), `migração sem ${name}`);
  check(repository.includes(`'${name}'`), `repositório sem ${name}`);
  check(new RegExp(`grant execute on function public\\.${name}\\(`).test(migration), `${name} sem grant para authenticated`);
  check(new RegExp(`revoke all on function public\\.${name}\\(`).test(migration), `${name} sem revoke para anon`);
});
['data-community-manage-role', 'data-community-manage-remove', 'data-community-manage-ban', 'data-community-room-code-rotate', 'data-community-unban']
  .forEach((hook) => check(html.includes(hook) || page.includes(hook), `tela sem ${hook}`));

// Sem permissão: escrita direta na tabela de membros fica só para entrar e sair; o banido não volta.
check(!/community_members_manager_update/.test(migration.replace(/drop policy if exists community_members_manager_update[^;]*;/, '')), 'política de update direto ainda existe');
check(/is_community_banned/.test(migration) && /DOKE_COMMUNITY_BANNED/.test(migration), 'banimento não bloqueia a entrada');
check(/security definer set search_path = ''/.test(migration), 'funções sem search_path fixo');
check(/is_community_owner_or_staff/.test(migration), 'papéis sem checagem de dono');

// Erro: mensagens claras e o botão só aparece para quem pode.
['DOKE_COMMUNITY_BANNED', 'DOKE_COMMUNITY_INVALID_TARGET'].forEach((code) => check(page.includes(code), `erro ${code} sem mensagem`));
check(/canManageMember/.test(page) && /row\.role === 'member' && \(viewerRole === 'moderator' \|\| can\('manage_members'\)\)/.test(page), 'moderador e quem tem cargo de membros só mexem em membro comum na tela');
check(/state\.room\.my_role !== 'owner'/.test(page), 'só o dono vê a troca de moderador');

// Banco: o teste cobre dono, moderador, membro, banido e código antigo.
['membro se promoveu', 'moderador removeu moderador', 'removeu o dono', 'banido voltou', 'banido entrou pelo codigo', 'codigo antigo aceito', 'nao-gestor desbaniu']
  .forEach((phrase) => check(dbTest.includes(phrase), `teste do banco sem o caso: ${phrase}`));

// Editar e excluir: só o dono, pelo banco; a tela só mostra os botões ao dono.
['update_community', 'delete_community'].forEach((name) => {
  check(editMigration.includes(`function public.${name}`), `migração sem ${name}`);
  check(repository.includes(`'${name}'`), `repositório sem ${name}`);
  check(new RegExp(`grant execute on function public\\.${name}\\(`).test(editMigration), `${name} sem grant`);
});
check((editMigration.match(/is_community_owner_or_staff/g) || []).length >= 2, 'editar e excluir sem checagem de dono');
check(page.includes("[data-community-room-edit]').hidden = item.my_role !== 'owner'") && page.includes("[data-community-room-delete]').hidden = item.my_role !== 'owner'"), 'botões de editar/excluir visíveis a quem não é dono');
['membro editou', 'membro excluiu', 'estranho editou', 'estranho excluiu', 'publicacoes ficaram orfas'].forEach((phrase) => check(editTest.includes(phrase), `teste 047 sem o caso: ${phrase}`));

// Denunciar e transferir: pelo banco, com recusas claras e sem toast fantasma.
['report_community_post', 'transfer_community_ownership'].forEach((name) => {
  check(reportMigration.includes(`function public.${name}`), `migração sem ${name}`);
  check(repository.includes(`'${name}'`), `repositório sem ${name}`);
  check(new RegExp(`grant execute on function public\\.${name}\\(`).test(reportMigration), `${name} sem grant`);
});
['data-community-post-report', 'data-community-manage-owner', 'data-community-report-form'].forEach((hook) => check(html.includes(hook) || page.includes(hook), `tela sem ${hook}`));
['DOKE_COMMUNITY_ALREADY_REPORTED', 'DOKE_COMMUNITY_INVALID_REASON'].forEach((code) => check(page.includes(code) && reportMigration.includes(code), `erro ${code} sem mensagem`));
check(!/DokeToast/.test(page), 'a página usa um toast que não existe');
['denunciou a propria', 'denunciou post de privada sem ser membro', 'denuncia duplicada aceita', 'nao-dono transferiu', 'transferiu para quem nao e membro', 'antigo dono transferiu de novo']
  .forEach((phrase) => check(reportTest.includes(phrase), `teste 048 sem o caso: ${phrase}`));

// event.currentTarget some depois de um await: o botão precisa ser guardado antes.
page.split("addEventListener('click', async (event) =>").slice(1).forEach((segment, index) => {
  const body = segment.split(/\n  \}\);\n/)[0];
  const target = body.indexOf('event.currentTarget');
  const wait = body.indexOf('await ');
  check(target === -1 || wait === -1 || target < wait, `manipulador assíncrono #${index + 1} lê event.currentTarget depois de um await`);
});

// Admin: só a equipe lista e decide as denúncias de comunidade, pelo banco.
['list_community_post_reports', 'resolve_community_post_report'].forEach((name) => {
  check(reviewMigration.includes(`function public.${name}`), `migração sem ${name}`);
  check(adminReports.includes(`'${name}'`), `admin sem ${name}`);
  check(new RegExp(`grant execute on function public\\.${name}\\(`).test(reviewMigration), `${name} sem grant`);
});
check((reviewMigration.match(/is_site_staff\(auth\.uid\(\)\)/g) || []).length >= 2, 'funções do admin sem checagem de equipe');
['nao-equipe listou denuncias', 'nao-equipe decidiu', 'ignorar escondeu a publicacao', 'decidiu duas vezes', 'publicacao oculta ainda aparece na sala']
  .forEach((phrase) => check(reviewTest.includes(phrase), `teste 049 sem o caso: ${phrase}`));

// Comentários e curtidas: tabelas sem acesso direto, tudo por funções que conferem quem é membro.
check(/alter table public\.community_post_comments enable row level security/.test(socialMigration), 'comentários sem RLS');
check(/alter table public\.community_post_likes enable row level security/.test(socialMigration), 'curtidas sem RLS');
check(/revoke all on public\.community_post_comments from anon, authenticated/.test(socialMigration), 'comentários com acesso direto');
['toggle_community_post_like', 'add_community_comment', 'list_community_comments', 'delete_community_comment'].forEach((name) => {
  check(socialMigration.includes(`function public.${name}`), `migração sem ${name}`);
  // Curtir virou reagir (20261219150000): a tela chama react_community_post.
  if (name !== 'toggle_community_post_like') check(new RegExp(`'${name}'`).test(repositoryCode), `repositório sem ${name}`);
});
['estranho curtiu', 'estranho comentou', 'comentarios da privada vazaram', 'comentario vazio aceito', 'comentario longo aceito', 'estranho apagou comentario', 'gestor nao apagou']
  .forEach((phrase) => check(socialTest.includes(phrase), `teste 050 sem o caso: ${phrase}`));
check(page.includes('data-community-reaction') && page.includes('data-community-comment-form'), 'tela sem reagir e comentar');
check(/'react_community_post'/.test(repositoryCode), 'repositório sem react_community_post');
check(page.includes('item.is_member'), 'tela mostra botões a quem não é membro');

// Fixar publicação: só gestor, uma por comunidade, pelo banco.
const pinMigration = read('supabase/migrations/20261217230000_community_pin_post.sql');
const pinTest = read('supabase/tests/051_community_pin_post_validation.sql');
check(pinMigration.includes('function public.pin_community_post') && /private\.is_community_manager\(v_community, uid\)/.test(pinMigration), 'fixar sem checagem de gestor');
check(pinMigration.includes('uq_community_posts_one_pinned'), 'fixar sem limite de uma por comunidade');
check(/grant execute on function public\.pin_community_post/.test(pinMigration), 'fixar sem grant');
['membro fixou', 'mais de uma fixada', 'fixada repetiu nas paginas seguintes', 'desafixar nao desafixou'].forEach((phrase) => check(pinTest.includes(phrase), `teste 051 sem o caso: ${phrase}`));
check(repositoryCode.includes("'pin_community_post'") && page.includes('data-community-post-pin'), 'tela ou repositório sem fixar');

// Avisos da comunidade: só triggers, sem função chamável pelo navegador.
const noticeMigration = read('supabase/migrations/20261217240000_community_notifications.sql');
const noticeTest = read('supabase/tests/052_community_notifications_validation.sql');
['community_comment', 'community_post_hidden', 'community_owner', 'community_removal'].forEach((type) => {
  check(noticeMigration.includes(`'${type}'`), `migração sem o aviso ${type}`);
  check(noticeMigration.includes(`create trigger ${type}_notification`), `aviso ${type} sem trigger`);
});
check(!/grant execute/.test(noticeMigration), 'função de aviso com grant');
['avisou quem comentou', 'aviso de ocultar errado', 'aviso de transferencia errado', 'aviso de remocao errado', 'excluir comunidade gerou aviso'].forEach((phrase) => check(noticeTest.includes(phrase), `teste 052 sem o caso: ${phrase}`));

// Revisão de segurança: publicar direto só aceita as colunas do cliente.
const columnsMigration = read('supabase/migrations/20261217250000_community_posts_insert_columns.sql');
check(columnsMigration.includes('revoke insert on public.community_posts from authenticated'), 'INSERT de publicações ainda amplo');
check(/grant insert \(community_id, author_id, body, title, status\)/.test(columnsMigration), 'colunas liberadas no INSERT mudaram');
check(!/pinned_at|created_at/.test(columnsMigration.match(/grant insert \([^)]*\)/)[0]), 'INSERT libera pinned_at ou created_at');
// channel_id (20261218120000), image_path (20261218190000) , poll_options (20261219100000) , reply_to_id (20261219150000) e file_path/name/kind (20261219160000) são liberados no INSERT e só entram quando há canal, imagem, enquete ou resposta.
check(/insert\(\{\s*community_id: communityId, author_id: authorId, body: [^}]*status: 'published',\s*\.\.\.\(channelId \? \{ channel_id: channelId \} : \{\}\), \.\.\.\(path && image \? \{ image_path: path \} : \{\}\), \.\.\.\(pollOptions \? \{ poll_options: pollOptions \} : \{\}\),\s*\.\.\.\(replyTo \? \{ reply_to_id: replyTo \} : \{\}\),\s*\.\.\.\(path && !image \? \{ file_path: path, file_name: [^}]*file_kind: [^}]*\} : \{\}\)\s*\}\)/.test(repositoryCode), 'publicar envia colunas fora da lista liberada');
check(read('supabase/tests/053_community_posts_insert_columns_validation.sql').includes('membro fixou ao publicar'), 'teste 053 sem o caso de fixar ao publicar');

// Sala no padrão do Mensagens: lista ao lado, detalhes em painel, campo de escrever embaixo.
const roomHtml = read('comunidade.html');
['data-community-sidebar', 'data-community-sidebar-back', 'data-community-view="list"', 'data-community-room-details-toggle', 'data-community-room-details', 'community-room__panes']
  .forEach((hook) => check(roomHtml.includes(hook), `comunidade.html sem ${hook}`));
check(roomHtml.indexOf('data-community-room-edit') > roomHtml.indexOf('data-community-room-details'), 'Editar fora do painel de detalhes');
check(roomHtml.indexOf('data-community-post-form') > roomHtml.indexOf('community-room__stream'), 'campo de escrever antes das publicações');
check(!/community-sidebar__rooms[\s\S]{0,900}(Regras|Eventos|Membros|Denúncias|Registro|cargos)[\s\S]*?<\/nav>/.test(roomHtml.slice(roomHtml.indexOf('community-sidebar__rooms'), roomHtml.indexOf('</nav>', roomHtml.indexOf('community-sidebar__rooms')) + 6)), '"Salas" mostra só salas');
check(page.includes("communityView = 'room'") && page.includes("communityView = 'list'"), 'comunidade.js não alterna menu e sala');
check(/doke-chat-composer__send[\s\S]*disabled/.test(roomHtml) && !/community-room__composer[^>]*>[\s\S]{0,400}hidden type="submit"/.test(roomHtml), 'campo de escrever não usa o componente padrão do chat');
check(page.includes('data-community-sidebar-name') && page.includes('setDetails'), 'comunidade.js sem lista lateral ou detalhes');

if (failures.length) {
  console.error('Community moderation contract failed:\n- ' + failures.join('\n- '));
  process.exit(1);
}
console.log('Community moderation contract passed.');
