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
      name: row.display_name || (row.username ? '@' + row.username : ''),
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

  async function list(postId) {
    // Os 100 mais novos, mostrados do mais antigo para o mais novo.
    const { data, error, count } = await client().from(table)
      .select('id, author_id, body, created_at', { count: 'exact' })
      .eq('post_id', postId).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(100);
    if (error) throw error;
    const authors = data.length ? await people([...new Set(data.map(row => row.author_id))]) : new Map();
    return {
      total: count ?? data.length,
      comments: data.reverse().map(row => ({ ...row, author: authors.get(row.author_id) }))
    };
  }

  async function add(postId, body) {
    const { error } = await client().from(table).insert({ post_id: postId, body });
    if (error) throw error;
  }

  async function remove(id) {
    const { data, error } = await client().from(table).delete().eq('id', id).select('id');
    if (error) throw error;
    // Sem permissão o banco não devolve erro, devolve zero linhas.
    if (!data?.length) throw new Error('Comentário não encontrado ou sem permissão.');
  }

  root.DokePublicationCommentsRepository = Object.freeze({ list, add, remove, people, viewerId, quotableService });
})(window);
