/* Comunidades. A autoridade é o servidor: lista, criação, entrada por código e publicações passam pelas
   funções public.list_communities, create_community, join_community_by_code, list_community_members e
   list_community_posts; entrar numa aberta, sair e publicar usam as tabelas, protegidas por RLS. */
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

  const list = ({ search = '', category = '', scope = 'all', id = null, limit = 24, offset = 0 } = {}) => call('list_communities', {
    p_search: search || null, p_category: category || null, p_scope: scope, p_id: id, p_limit: limit, p_offset: offset
  });

  const create = ({ name, description = '', visibility, category }) => call('create_community', {
    p_name: name, p_description: description, p_visibility: visibility, p_category: category, p_city: null, p_state: null
  });

  const joinByCode = (code) => call('join_community_by_code', { p_code: code });
  const members = (communityId) => call('list_community_members', { p_community_id: communityId, p_limit: 50 });
  const posts = (communityId, before = null) => call('list_community_posts', { p_community_id: communityId, p_limit: 30, p_before: before });

  async function joinOpen(communityId) {
    const { error } = await client().from('community_members').insert({ community_id: communityId, user_id: await viewerId(), role: 'member' });
    // Já ser membro (outra aba) não é erro.
    if (error && error.code !== '23505') throw error;
  }

  async function leave(communityId) {
    const { error } = await client().from('community_members').delete().eq('community_id', communityId).eq('user_id', await viewerId());
    if (error) throw error;
  }

  async function publish(communityId, body) {
    const { error } = await client().from('community_posts').insert({
      community_id: communityId, author_id: await viewerId(), body: String(body || '').trim(), status: 'published'
    });
    if (error) throw error;
  }

  async function removePost(postId) {
    const { error } = await client().from('community_posts').delete().eq('id', postId);
    if (error) throw error;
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
  const toggleLike = (postId) => call('toggle_community_post_like', { p_post_id: postId });
  const addComment = (postId, body) => call('add_community_comment', { p_post_id: postId, p_body: body });
  const comments = (postId) => call('list_community_comments', { p_post_id: postId, p_limit: 50 });
  const removeComment = (commentId) => call('delete_community_comment', { p_comment_id: commentId });

  root.DokeCommunityRepository = Object.freeze({
    viewerId, list, create, joinByCode, joinOpen, leave, members, posts, publish, removePost, inviteCode,
    removeMember, setRole, rotateCode, bans, unban, update, remove, reportPost, transfer, pinPost, toggleLike, addComment, comments, removeComment
  });
})(window);
