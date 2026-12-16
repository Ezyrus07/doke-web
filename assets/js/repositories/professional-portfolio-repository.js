(function (root) {
  'use strict';

  function client() {
    const api = root.DokeSupabase?.getClient();
    if (!api) throw new Error('Serviço de publicações indisponível.');
    return api;
  }

  const table = 'professional_portfolio_posts';
  const bucket = 'professional-portfolio';
  const pathFor = (ownerId, id) => ownerId + '/' + id;

  async function list(ownerId) {
    const api = client();
    const { data, error } = await api.from(table).select('id, description, published_at')
      .eq('professional_id', ownerId).order('published_at', { ascending: false })
      .order('id', { ascending: false }).limit(24);
    if (error) throw error;
    if (!data.length) return [];
    const paths = data.map(post => pathFor(ownerId, post.id));
    const signed = await api.storage.from(bucket).createSignedUrls(paths, 3600);
    if (signed.error) throw signed.error;
    const urls = new Map(signed.data.map(photo => [photo.path, photo.signedUrl]));
    return data.map(post => ({ ...post, professional_id: ownerId, photo: urls.get(pathFor(ownerId, post.id)) }));
  }

  // Página inicial: as publicações mais novas de todos os profissionais.
  async function listRecent(limit = 8, id) {
    const api = client();
    let query = api.from(table).select('id, professional_id, description, published_at');
    if (id) query = query.eq('id', id);
    const { data, error } = await query
      .order('published_at', { ascending: false }).order('id', { ascending: false }).limit(limit);
    if (error) throw error;
    if (!data.length) return [];
    const paths = data.map(post => pathFor(post.professional_id, post.id));
    const signed = await api.storage.from(bucket).createSignedUrls(paths, 3600);
    if (signed.error) throw signed.error;
    const urls = new Map(signed.data.map(photo => [photo.path, photo.signedUrl]));
    return data.map(post => ({ ...post, photo: urls.get(pathFor(post.professional_id, post.id)) }));
  }

  async function publish(ownerId, draft) {
    const api = client();
    const { data, error } = await api.auth.getUser();
    if (error || data.user?.id !== ownerId) throw new Error('Sessão profissional indisponível.');
    const path = pathFor(ownerId, draft.id);
    if (!draft.uploaded) {
      const result = await api.storage.from(bucket).upload(path, draft.file, { contentType: draft.file.type });
      if (result.error && String(result.error.statusCode) !== '409') throw result.error;
      draft.uploaded = true;
    }
    const result = await api.from(table).insert({
      id: draft.id, professional_id: ownerId, description: draft.description
    });
    if (result.error && result.error.code !== '23505') throw result.error;
  }

  // Sem permissão, o banco não devolve erro: devolve zero linhas.
  function requireRow(result) {
    if (result.error) throw result.error;
    if (!result.data?.length) throw new Error('Publicação não encontrada ou sem permissão.');
  }

  async function update(ownerId, id, description) {
    requireRow(await client().from(table).update({ description })
      .eq('id', id).eq('professional_id', ownerId).select('id'));
  }

  async function remove(ownerId, id) {
    const api = client();
    requireRow(await api.from(table).delete().eq('id', id).eq('professional_id', ownerId).select('id'));
    // Sem a linha a foto já não é pública; se apagar o arquivo falhar, a publicação continua apagada.
    await api.storage.from(bucket).remove([pathFor(ownerId, id)]);
  }

  root.DokeProfessionalPortfolioRepository = Object.freeze({ list, listRecent, publish, update, remove });
})(window);
