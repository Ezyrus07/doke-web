/* Comunidades. A autoridade é o servidor: lista, criação, entrada por código e publicações passam pelas
   funções public.list_communities, create_community, join_community_by_code, list_community_members e
   list_community_posts; entrar numa aberta, sair e publicar usam as tabelas, protegidas por RLS.
   Capas e imagens de publicação ficam em buckets privados; as listas devolvem links assinados temporários. */
(function (root) {
  'use strict';

  const client = () => root.DokeSupabase.getClient();

  async function viewerId() {
    const api = root.DokeSupabase?.getClient();
    if (!api) return '';
    const { data } = await api.auth.getSession();
    return data?.session?.user?.id || '';
  }

  async function call(name, args) {
    const { data, error } = await client().rpc(name, args);
    if (error) throw error;
    return data;
  }

  const COVER_BUCKET = 'community-covers';
  const IMAGE_BUCKET = 'community-post-images';
  const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  const COVER_MAX_BYTES = 5 * 1024 * 1024;
  const SIGNED_URL_SECONDS = 3600;

  // Um único pedido assina todos os arquivos da lista; se falhar, a tela só fica sem a imagem.
  async function withSignedUrls(items, bucket, pathKey, urlKey) {
    const paths = [...new Set((items || []).map((item) => item[pathKey]).filter(Boolean))];
    if (!paths.length) return items;
    const urls = new Map();
    try {
      const { data } = await client().storage.from(bucket).createSignedUrls(paths, SIGNED_URL_SECONDS);
      (data || []).forEach((entry) => { if (entry.signedUrl && entry.path) urls.set(entry.path, entry.signedUrl); });
    } catch (error) {
      console.warn('[DokeCommunity] imagem indisponível', error);
    }
    return items.map((item) => ({ ...item, [urlKey]: urls.get(item[pathKey]) || '' }));
  }
  const withImageUrls = (items) => withSignedUrls(items, IMAGE_BUCKET, 'image_path', 'image_url');

  const list = async ({ search = '', category = '', scope = 'all', id = null, limit = 24, offset = 0 } = {}) => withSignedUrls(await call('list_communities', {
    p_search: search || null, p_category: category || null, p_scope: scope, p_id: id, p_limit: limit, p_offset: offset
  }), COVER_BUCKET, 'cover_path', 'cover_url');

  // Devolve o motivo da recusa em português, ou '' se o arquivo serve como capa.
  const coverProblem = (file) => {
    if (!file) return 'Escolha uma imagem.';
    if (!COVER_TYPES.includes(file.type)) return 'Use uma imagem JPG, PNG ou WebP.';
    if (file.size > COVER_MAX_BYTES) return 'A imagem pode ter no máximo 5 MB.';
    return '';
  };

  // file = arquivo novo; file = null remove a capa. O arquivo antigo é apagado depois que o banco troca o caminho.
  async function setCover(communityId, file) {
    const bucket = client().storage.from(COVER_BUCKET);
    let path = null;
    if (file) {
      const problem = coverProblem(file);
      if (problem) throw new Error('DOKE_COMMUNITY_INVALID_COVER ' + problem);
      path = communityId + '/' + root.crypto.randomUUID();
      const { error } = await bucket.upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw error;
    }
    let previous = null;
    try {
      previous = await call('set_community_cover', { p_community_id: communityId, p_path: path });
    } catch (error) {
      if (path) await bucket.remove([path]).catch(() => {});
      throw error;
    }
    if (previous && previous !== path) await bucket.remove([previous]).catch(() => {});
    return path;
  }

  const create = ({ name, description = '', visibility, category }) => call('create_community', {
    p_name: name, p_description: description, p_visibility: visibility, p_category: category, p_city: null, p_state: null
  });

  // Vale só para quem está logado; o campo ausente fica como está.
  const setPreference = (communityId, { muted = null, pinned = null }) => call('set_community_preference', { p_community_id: communityId, p_muted: muted, p_pinned: pinned });
  const joinByCode = (code) => call('join_community_by_code', { p_code: code });
  const members = (communityId, search = '') => call('list_community_members', { p_community_id: communityId, p_limit: 50, ...(search ? { p_search: search } : {}) });
  // Busca e ordem só vão no pedido quando usadas.
  const posts = async (communityId, before = null, channelId = null, { search = '', sort = 'recent', offset = 0 } = {}) => withSignedUrls(await withImageUrls(await call('list_community_posts', {
    p_community_id: communityId, p_limit: 30, p_before: before, p_channel_id: channelId,
    ...(search ? { p_search: search } : {}), ...(sort !== 'recent' ? { p_sort: sort, p_offset: offset } : {})
  })), FILE_BUCKET, 'file_path', 'file_url');
  // option nulo retira o voto.
  const vote = (postId, option) => call('vote_community_poll', { p_post_id: postId, p_option: option });
  const myPermissions = (communityId) => call('my_community_permissions', { p_community_id: communityId });
  const myBan = (communityId) => call('my_community_ban', { p_community_id: communityId });
  const reports = async (communityId) => withImageUrls(await call('list_community_reports', { p_community_id: communityId }));
  const serviceCategory = async (communityId) => (await call('community_service_category', { p_community_id: communityId })) || '';
  const setServiceCategory = (communityId, category) => call('set_community_service_category', { p_community_id: communityId, p_category: category || null });
  const recommendations = async (communityId) => (await call('list_community_recommendations', { p_community_id: communityId })) || [];
  const removeRecommendation = (communityId, professionalId) => call('remove_my_recommendation', { p_community_id: communityId, p_professional_id: professionalId });
  const events = async (communityId) => (await call('list_community_events', { p_community_id: communityId })) || [];
  const saveEvent = (communityId, eventId, { title, startsAt, place, description }) => call('save_community_event', {
    p_community_id: communityId, p_event_id: eventId || null, p_title: title, p_starts_at: startsAt, p_place: place, p_description: description
  });
  const deleteEvent = (eventId) => call('delete_community_event', { p_event_id: eventId });
  const attendEvent = (eventId, going) => call('attend_community_event', { p_event_id: eventId, p_going: going });
  const modLog = async (communityId) => (await call('list_community_mod_log', { p_community_id: communityId })) || [];
  const resolveReport = (reportId, hide) => call('resolve_community_report', { p_report_id: reportId, p_hide: hide });
  const roles = (communityId) => call('list_community_roles', { p_community_id: communityId });
  const createRole = (communityId, name, permissions, color) => call('create_community_role', { p_community_id: communityId, p_name: name, p_permissions: permissions, p_color: color || null });
  const updateRole = (roleId, name, permissions, color) => call('update_community_role', { p_role_id: roleId, p_name: name, p_permissions: permissions, p_color: color || null });
  const deleteRole = (roleId) => call('delete_community_role', { p_role_id: roleId });
  const assignRole = (communityId, userId, roleId = null, remove = false) => call('assign_community_role', { p_community_id: communityId, p_user_id: userId, p_role_id: roleId, p_remove: remove });
  const memberRoles = async (communityId) => (await call('list_community_member_roles', { p_community_id: communityId })) || [];
  const channels = (communityId) => call('list_community_channels', { p_community_id: communityId });
  const createChannel = (communityId, name, readOnly) => call('create_community_channel', { p_community_id: communityId, p_name: name, p_read_only: !!readOnly });
  const updateChannel = (channelId, name, readOnly) => call('update_community_channel', { p_channel_id: channelId, p_name: name, p_read_only: !!readOnly });
  const deleteChannel = (channelId) => call('delete_community_channel', { p_channel_id: channelId });

  async function joinOpen(communityId) {
    const { error } = await client().from('community_members').insert({ community_id: communityId, user_id: await viewerId(), role: 'member' });
    // Já ser membro (outra aba) não é erro.
    if (error && error.code !== '23505') throw error;
  }

  async function leave(communityId) {
    const { error } = await client().from('community_members').delete().eq('community_id', communityId).eq('user_id', await viewerId());
    if (error) throw error;
  }

  // Com imagem: sobe o arquivo na pasta de quem publica e só então grava; se a gravação falhar, o arquivo sai.
  const FILE_BUCKET = 'community-post-files';
  const FILE_MAX_BYTES = 10 * 1024 * 1024;
  const FILE_TYPES = ['application/pdf', 'audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg'];
  // Devolve o motivo da recusa, ou '' se o arquivo pode ir como anexo.
  const fileProblem = (file) => {
    if (!file || !FILE_TYPES.includes(file.type)) return 'Envie uma imagem, um PDF ou um áudio.';
    return file.size > FILE_MAX_BYTES ? 'O arquivo pode ter no máximo 10 MB.' : '';
  };

  async function publish(communityId, body, channelId = null, file = null, pollOptions = null, replyTo = null, options = {}) {
    const authorId = await viewerId();
    if (options.expectedAuthorId && options.expectedAuthorId !== authorId) throw new Error('share-session-changed');
    const image = !!file && file.type.startsWith('image/');
    const bucket = client().storage.from(image ? IMAGE_BUCKET : FILE_BUCKET);
    let path = null;
    if (file) {
      const problem = image ? coverProblem(file) : fileProblem(file);
      if (problem) throw new Error('DOKE_COMMUNITY_INVALID_FILE ' + problem);
      path = communityId + '/' + authorId + '/' + root.crypto.randomUUID();
      const { error } = await bucket.upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw error;
    }
    const { error } = await client().from('community_posts').insert({
      community_id: communityId, author_id: authorId, body: String(body || '').trim(), status: 'published',
      ...(channelId ? { channel_id: channelId } : {}), ...(path && image ? { image_path: path } : {}), ...(pollOptions ? { poll_options: pollOptions } : {}),
      ...(replyTo ? { reply_to_id: replyTo } : {}),
      ...(path && !image ? { file_path: path, file_name: file.name.slice(-120), file_kind: file.type === 'application/pdf' ? 'pdf' : 'audio' } : {})
    });
    if (error) {
      if (path) await bucket.remove([path]).catch(() => {});
      throw error;
    }
  }

  // A política do banco só deixa o autor, ainda membro, editar; sem linha devolvida, nada foi salvo.
  async function editPost(postId, body) {
    const { data, error } = await client().from('community_posts').update({ body: String(body || '').trim() }).eq('id', postId).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('DOKE_COMMUNITY_EDIT_NOT_ALLOWED');
  }

  // A imagem só sai se a publicação saiu mesmo: o banco pode recusar sem devolver erro.
  async function removePost(postId, imagePath = '', filePath = '') {
    const { data, error } = await client().from('community_posts').delete().eq('id', postId).select('id');
    if (error) throw error;
    if (filePath && data?.length) await client().storage.from(FILE_BUCKET).remove([filePath]).catch(() => {});
    if (imagePath && data?.length) await client().storage.from(IMAGE_BUCKET).remove([imagePath]).catch(() => {});
  }

  // Só dono e moderadores enxergam o código (RLS em community_invite_codes).
  async function inviteCode(communityId) {
    const { data, error } = await client().from('community_invite_codes').select('code').eq('community_id', communityId).maybeSingle();
    if (error) throw error;
    return data?.code || '';
  }

  const removeMember = (communityId, userId, ban = false) => call('remove_community_member', { p_community_id: communityId, p_user_id: userId, p_ban: ban });
  const setRole = (communityId, userId, role) => call('set_community_member_role', { p_community_id: communityId, p_user_id: userId, p_role: role });
  const rotateCode = (communityId) => call('rotate_community_code', { p_community_id: communityId });
  const bans = (communityId) => call('list_community_bans', { p_community_id: communityId });
  const unban = (communityId, userId) => call('unban_community_member', { p_community_id: communityId, p_user_id: userId });

  const update = (communityId, { name, description = '', category }) => call('update_community', { p_community_id: communityId, p_name: name, p_description: description, p_category: category });
  const remove = (communityId) => call('delete_community', { p_community_id: communityId });

  const reportPost = (postId, reason) => call('report_community_post', { p_post_id: postId, p_reason: reason });
  const transfer = (communityId, userId) => call('transfer_community_ownership', { p_community_id: communityId, p_user_id: userId });

  const pinPost = (postId, pinned) => call('pin_community_post', { p_post_id: postId, p_pinned: pinned });
  // p_reaction nulo retira a reação de quem está logado.
  const react = (postId, reaction) => call('react_community_post', { p_post_id: postId, p_reaction: reaction });
  const addComment = (postId, body, parentId = null) => call('add_community_comment', {
    p_post_id: postId, p_body: body, ...(parentId ? { p_parent_id: parentId } : {})
  });
  const comments = (postId) => call('list_community_comments', { p_post_id: postId, p_limit: 50 });
  // Vazio volta ao texto padrão.
  const welcome = async (communityId) => (await call('get_community_welcome', { p_community_id: communityId })) || '';
  const saveWelcome = (communityId, message) => call('set_community_welcome', { p_community_id: communityId, p_message: message });
  const rules = (communityId) => call('list_community_rules', { p_community_id: communityId });
  const saveRules = (communityId, list) => call('save_community_rules', { p_community_id: communityId, p_rules: list });
  const filters = async (communityId) => ((await call('get_community_filters', { p_community_id: communityId })) || [])[0] || null;
  const saveFilters = (communityId, blockLinks, words) => call('set_community_filters', { p_community_id: communityId, p_block_links: blockLinks, p_words: words });

  const removeComment = (commentId) => call('delete_community_comment', { p_comment_id: commentId });

  root.DokeCommunityRepository = Object.freeze({
    viewerId, list, coverProblem, setCover, create, joinByCode, joinOpen, leave, members, posts, myPermissions, myBan, reports, resolveReport, modLog, recommendations, removeRecommendation, events, serviceCategory, setServiceCategory, saveEvent, deleteEvent, attendEvent, roles, createRole, updateRole, deleteRole, assignRole, memberRoles, channels, createChannel, updateChannel, deleteChannel, fileProblem, publish, vote, setPreference, editPost, removePost, inviteCode,
    removeMember, setRole, rotateCode, bans, unban, update, remove, reportPost, transfer, pinPost, react, addComment, comments, removeComment,
    welcome, saveWelcome, rules, saveRules, filters, saveFilters
  });
})(window);
