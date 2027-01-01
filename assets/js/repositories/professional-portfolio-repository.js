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

  // Todas as colunas: a lista continua abrindo enquanto a coluna de vídeo não existir no banco.
  const fields = '*';
  const pathsOf = (post) => Array.from({ length: post.photo_count || 1 }, (_, index) =>
    pathFor(post.professional_id, post.id) + (index ? '-' + (index + 1) : ''))
    .concat(post.has_video ? pathFor(post.professional_id, post.id) + '-2' : []);

  // Um endereço temporário para cada foto de cada publicação.
  async function withPhotos(api, posts) {
    if (!posts.length) return [];
    const signed = await api.storage.from(bucket).createSignedUrls(posts.flatMap(pathsOf), 3600);
    if (signed.error) throw signed.error;
    const urls = new Map(signed.data.map(photo => [photo.path, photo.signedUrl]));
    return posts.map(post => {
      const found = pathsOf(post).map(path => urls.get(path));
      const video = post.has_video ? found.pop() : undefined;
      const photos = found.filter(Boolean);
      return { ...post, photos, photo: photos[0], video };
    });
  }

  // jobs: só as fotos de serviços feitos pela Kontrat, que nascem de um pedido.
  async function list(ownerId, from = 0, size = 24, { jobs = false } = {}) {
    const api = client();
    let query = api.from(table).select(fields).eq('professional_id', ownerId);
    if (jobs) query = query.not('order_id', 'is', null);
    const { data, error } = await query.order('published_at', { ascending: false })
      .order('id', { ascending: false }).range(from, from + size - 1);
    if (error) throw error;
    return withPhotos(api, data);
  }

  // Página inicial: as publicações mais novas de todos os profissionais.
  // video: true traz só os workers, false só as fotos; sem isso, tudo.
  // products: true traz só as de produto (busca de Produtos); sem isso, só as de serviço. Com id, qualquer uma.
  async function listRecent(limit = 8, id, { video, products } = {}) {
    const api = client();
    const read = (scoped) => {
      let query = api.from(table).select(fields);
      if (id) query = query.eq('id', id);
      if (video !== undefined) query = query.eq('has_video', video);
      if (scoped) query = products ? query.not('product_id', 'is', null) : query.is('product_id', null);
      return query.order('published_at', { ascending: false }).order('id', { ascending: false }).limit(limit);
    };
    let { data, error } = await read(!id);
    // Banco ainda sem a coluna do produto: não há publicação de produto, e as de serviço continuam abrindo.
    if (error?.code === '42703') {
      if (products) return [];
      ({ data, error } = await read(false));
    }
    if (error) throw error;
    return withPhotos(api, data);
  }

  // As publicações que quem está vendo curtiu, da curtida mais nova para a mais antiga.
  // A regra do banco só entrega as curtidas da própria pessoa.
  async function listLiked() {
    const api = client();
    const likes = await api.from('professional_portfolio_likes').select('post_id')
      .order('created_at', { ascending: false }).limit(24);
    if (likes.error) throw likes.error;
    const ids = likes.data.map(like => like.post_id);
    if (!ids.length) return [];
    const { data, error } = await api.from(table).select(fields).in('id', ids);
    if (error) throw error;
    return withPhotos(api, ids.map(id => data.find(post => post.id === id)).filter(Boolean));
  }

  // Só existe depois que o banco aceita guardar o trecho do vídeo.
  async function supportsTrim() {
    const { error } = await client().rpc('portfolio_video_trim');
    return !error;
  }

  async function publish(ownerId, draft) {
    const api = client();
    const { data, error } = await api.auth.getUser();
    if (error || data.user?.id !== ownerId) throw new Error('Sessão profissional indisponível.');
    const path = pathFor(ownerId, draft.id);
    const files = [draft.file, ...(draft.video ? [draft.video] : draft.extras || [])];
    if (!draft.uploaded) {
      for (const [index, file] of files.entries()) {
        const result = await api.storage.from(bucket)
          .upload(path + (index ? '-' + (index + 1) : ''), file, { contentType: file.type });
        if (result.error && String(result.error.statusCode) !== '409') throw result.error;
      }
      draft.uploaded = true;
    }
    const result = await api.from(table).insert({
      id: draft.id, professional_id: ownerId, description: draft.description,
      ...(draft.orderId && { order_id: draft.orderId }),
      ...(draft.productId && { product_id: draft.productId }),
      ...(draft.video
        ? { has_video: true, video_frame: draft.videoFrame }
        : files.length > 1 && { photo_count: files.length, before_after: Boolean(draft.beforeAfter) && files.length === 2 })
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
    await api.storage.from(bucket).remove(pathsOf({ professional_id: ownerId, id, photo_count: 4 }));
  }

  root.DokeProfessionalPortfolioRepository = Object.freeze({ list, listRecent, listLiked, publish, update, remove, supportsTrim });
})(window);
