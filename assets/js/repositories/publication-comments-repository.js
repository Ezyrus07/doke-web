(function (root) {
  'use strict';

  const table = 'professional_portfolio_comments';

  function client() {
    const api = root.DokeSupabase?.getClient();
    if (!api) throw new Error('Serviço de comentários indisponível.');
    return api;
  }

  // Nome e foto públicos de quem escreveu ou publicou.
  async function people(ids) {
    const { data, error } = await client().from('user_profiles')
      .select('user_id, display_name, username, avatar_url').in('user_id', ids);
    if (error) throw error;
    return new Map(data.map(row => [row.user_id, {
      name: row.username ? '@' + row.username : row.display_name || '',
      avatar: row.avatar_url || ''
    }]));
  }

  async function viewerId() {
    const { data } = await client().auth.getSession();
    return data?.session?.user?.id || '';
  }

  // Primeiro anúncio publicado do profissional: é por ele que se pede orçamento.
  async function quotableService(ownerId) {
    const { data, error } = await client().from('services').select('id')
      .eq('professional_id', ownerId).eq('status', 'published').order('created_at').limit(1);
    if (error) throw error;
    return data[0]?.id || '';
  }

  async function likes(postId) {
    // O total e a curtida de quem está vendo são pedidos juntos.
    const [total, own] = await Promise.all([
      client().rpc('portfolio_like_count', { p_post: postId }),
      viewerId().then(id => id ? client().from('professional_portfolio_likes').select('post_id').eq('post_id', postId) : { data: [] })
    ]);
    if (total.error) throw total.error;
    if (own.error) throw own.error;
    return { total: total.data, liked: own.data.length > 0 };
  }

  async function setLike(postId, liked) {
    const likesTable = client().from('professional_portfolio_likes');
    const { error } = liked ? await likesTable.insert({ post_id: postId }) : await likesTable.delete().eq('post_id', postId);
    // Curtir duas vezes (outra aba) não é erro.
    if (error && error.code !== '23505') throw error;
    document.dispatchEvent(new CustomEvent('doke:portfolio-like-changed'));
  }

  async function report(postId, reason) {
    const { error } = await client().from('professional_portfolio_reports').insert({ post_id: postId, reason });
    // Denunciar de novo a mesma publicação não é erro para quem denuncia.
    if (error && error.code !== '23505') throw error;
  }

  async function list(postId) {
    // Os 100 mais novos, mostrados do mais antigo para o mais novo.
    const { data, error, count } = await client().from(table)
      .select('*', { count: 'exact' })
      .eq('post_id', postId).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(100);
    if (error) throw error;
    const authors = data.length ? await people([...new Set(data.map(row => row.author_id))]) : new Map();
    // Sem a função no banco, o coração não aparece.
    const likes = data.length && client().rpc ? await client().rpc('portfolio_comment_likes', { p_post: postId }) : { error: true };
    const liked = new Map((likes.data || []).map(row => [row.comment_id, row]));
    return {
      total: count ?? data.length,
      comments: data.reverse().map(row => ({ ...row, author: authors.get(row.author_id),
        ...(!likes.error && { likes: liked.get(row.id)?.total || 0, liked: Boolean(liked.get(row.id)?.liked) }) }))
    };
  }

  async function add(postId, body, parentId) {
    const { error } = await client().from(table).insert({ post_id: postId, body, ...(parentId && { parent_id: parentId }) });
    if (error) throw error;
  }

  async function likeComment(id, liked) {
    const table = client().from('professional_portfolio_comment_likes');
    const { error } = await (liked ? table.insert({ comment_id: id }) : table.delete().eq('comment_id', id));
    // Tocar duas vezes não é erro.
    if (error && error.code !== '23505') throw error;
  }

  async function remove(id) {
    const { data, error } = await client().from(table).delete().eq('id', id).select('id');
    if (error) throw error;
    // Sem permissão o banco não devolve erro, devolve zero linhas.
    if (!data?.length) throw new Error('Comentário não encontrado ou sem permissão.');
  }

  root.DokePublicationCommentsRepository = Object.freeze({ list, add, likeComment, remove, people, viewerId, quotableService, likes, setLike, report });
})(window);
