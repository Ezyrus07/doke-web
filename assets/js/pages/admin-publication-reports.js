// Fila de publicações denunciadas. Quem decide o que a pessoa pode ver e fazer é o banco.
(function (root) {
  'use strict';
  if (root.KontratAdminPublicationReports) return;

  const node = (tag, className, text) => {
    const el = document.createElement(tag);
    el.className = className;
    if (text) el.textContent = text;
    return el;
  };
  const empty = (list, text) => {
    const box = node('div', 'doke-empty-state doke-empty-state--compact');
    box.append(node('p', '', text));
    list.replaceChildren(box);
  };

  // Vindo pela navegação interna o SDK pode ainda estar chegando.
  async function supabase() {
    const sdk = document.querySelector('script[src*="@supabase/supabase-js"]');
    if (!root.supabase && sdk) await new Promise((done) => {
      sdk.addEventListener('load', done, { once: true });
      sdk.addEventListener('error', done, { once: true });
    });
    const client = root.DokeSupabase?.getClient();
    if (!client) throw new Error('Autoridade indisponível.');
    return client;
  }

  async function render() {
    const list = document.querySelector('[data-admin-reports]');
    if (!list) return;
    try {
      const client = await supabase();
      const reports = await client.from('professional_portfolio_reports').select('post_id, reason, created_at')
        .is('resolved_at', null).order('created_at').limit(50);
      if (reports.error) throw reports.error;
      const community = await client.rpc('list_community_post_reports');
      if (community.error) throw community.error;
      const ratings = await client.rpc('list_product_review_reports');
      if (ratings.error) throw ratings.error;
      const ratingReports = ratings.data || [];
      const byPost = Map.groupBy(reports.data, (report) => report.post_id);
      const badge = document.querySelector('[data-admin-stat="reports"]');
      if (badge) {
        badge.textContent = byPost.size + community.data.length + ratingReports.length;
        badge.hidden = !(byPost.size + community.data.length + ratingReports.length);
      }
      if (!reports.data.length && !community.data.length && !ratingReports.length) return empty(list, 'Nenhuma denúncia em aberto.');
      const posts = reports.data.length
        ? await client.from('professional_portfolio_posts').select('*').in('id', [...byPost.keys()])
        : { data: [] };
      if (posts.error) throw posts.error;
      const communityCards = community.data.map((report) => communityCard(client, report));
      const cards = await Promise.all(posts.data.map(async (post) => {
        const card = node('article', 'admin-list-item');
        const reasons = byPost.get(post.id);
        card.append(
          node('h3', 'admin-list-item__title', post.description || 'Publicação sem descrição'),
          ...reasons.map((report) => node('p', 'admin-list-item__copy', 'Motivo: ' + report.reason))
        );
        const actions = node('div', 'admin-list-item__actions');
        // Todas as fotos: a que motivou a denúncia pode não ser a primeira.
        const base = post.professional_id + '/' + post.id;
        const photos = await client.storage.from('professional-portfolio').createSignedUrls(
          Array.from({ length: post.photo_count }, (_, index) => base + (index ? '-' + (index + 1) : '')), 3600);
        (photos.data || []).filter((photo) => photo.signedUrl).forEach((photo, index) => {
          const link = node('a', 'doke-btn doke-btn--ghost doke-btn--sm',
            post.photo_count > 1 ? 'Ver foto ' + (index + 1) : 'Ver foto');
          link.href = photo.signedUrl;
          link.target = '_blank';
          link.rel = 'noopener';
          actions.append(link);
        });
        for (const [label, hide, style] of [['Ocultar publicação', true, 'danger'], ['Ignorar denúncia', false, 'tonal']]) {
          const button = node('button', 'doke-btn doke-btn--sm doke-btn--' + style, label);
          button.type = 'button';
          button.addEventListener('click', () => resolve(client, post.id, hide, button));
          actions.append(button);
        }
        if (post.has_video) {
          const video = await client.storage.from('professional-portfolio').createSignedUrl(base + '-2', 3600);
          if (video.data) {
            const link = node('a', 'doke-btn doke-btn--ghost doke-btn--sm', 'Ver vídeo');
            link.href = video.data.signedUrl;
            link.target = '_blank';
            link.rel = 'noopener';
            actions.append(link);
          }
        }
        card.append(actions);
        return card;
      }));
      const ratingCards = await Promise.all(ratingReports.map((report) => ratingCard(client, report)));
      list.replaceChildren(...ratingCards, ...communityCards, ...cards);
    } catch {
      empty(list, 'Não foi possível carregar as denúncias.');
    }
  }

  // Denúncia de avaliação de produto: nota, texto e fotos bastam para decidir.
  async function ratingCard(client, report) {
    const card = node('article', 'admin-list-item');
    card.append(
      node('h3', 'admin-list-item__title', report.body || 'Avaliação sem comentário'),
      node('p', 'admin-list-item__copy', report.product_name + ' · nota ' + report.rating + (report.author_username ? ' · autor @' + report.author_username : '')),
      node('p', 'admin-list-item__copy', 'Motivo: ' + report.reason)
    );
    const actions = node('div', 'admin-list-item__actions');
    const photos = report.photo_paths?.length ? await client.storage.from('product-review-media').createSignedUrls(report.photo_paths, 3600) : { data: [] };
    (photos.data || []).filter((photo) => photo.signedUrl).forEach((photo, index) => {
      const link = node('a', 'doke-btn doke-btn--ghost doke-btn--sm', report.photo_paths.length > 1 ? 'Ver foto ' + (index + 1) : 'Ver foto');
      link.href = photo.signedUrl;
      link.target = '_blank';
      link.rel = 'noopener';
      actions.append(link);
    });
    for (const [label, hide, style] of [['Ocultar avaliação', true, 'danger'], ['Ignorar denúncia', false, 'tonal']]) {
      const button = node('button', 'doke-btn doke-btn--sm doke-btn--' + style, label);
      button.type = 'button';
      button.addEventListener('click', async () => {
        if (hide && !await root.DokeDialog.confirm('Ela e as fotos saem da página do produto.', { title: 'Ocultar avaliação?', confirmText: 'Ocultar', danger: true })) return;
        button.disabled = true;
        const { error } = await client.rpc('resolve_product_review_report', { p_report_id: report.report_id, p_hide: hide });
        if (error) {
          button.disabled = false;
          root.DokeDialog?.alert?.('Não foi possível concluir. Tente novamente.', { title: 'Denúncias' });
          return;
        }
        render();
      });
      actions.append(button);
    }
    card.append(actions);
    return card;
  }

  // Denúncia de publicação de comunidade: texto, autor e motivo bastam para decidir.
  function communityCard(client, report) {
    const card = node('article', 'admin-list-item');
    card.append(
      node('h3', 'admin-list-item__title', report.body),
      node('p', 'admin-list-item__copy', 'Comunidade: ' + report.community_name + (report.author_username ? ' · autor @' + report.author_username : '')),
      node('p', 'admin-list-item__copy', 'Motivo: ' + report.reason)
    );
    const actions = node('div', 'admin-list-item__actions');
    for (const [label, hide, style] of [['Ocultar publicação', true, 'danger'], ['Ignorar denúncia', false, 'tonal']]) {
      const button = node('button', 'doke-btn doke-btn--sm doke-btn--' + style, label);
      button.type = 'button';
      button.addEventListener('click', () => resolveCommunity(client, report.report_id, hide, button));
      actions.append(button);
    }
    card.append(actions);
    return card;
  }

  async function resolveCommunity(client, reportId, hide, button) {
    if (hide && !await root.DokeDialog.confirm('Ela deixa de aparecer na comunidade.',
      { title: 'Ocultar publicação?', confirmText: 'Ocultar', danger: true })) return;
    button.disabled = true;
    const { error } = await client.rpc('resolve_community_post_report', { p_report_id: reportId, p_hide: hide });
    if (error) {
      button.disabled = false;
      root.DokeDialog?.alert?.('Não foi possível concluir. Tente novamente.', { title: 'Denúncias' });
      return;
    }
    render();
  }

  async function resolve(client, postId, hide, button) {
    if (hide && !await root.DokeDialog.confirm('Ela deixa de aparecer para o público e o profissional é avisado.',
      { title: 'Ocultar publicação?', confirmText: 'Ocultar', danger: true })) return;
    button.disabled = true;
    const { error } = await client.rpc('resolve_portfolio_report', { p_post: postId, p_hide: hide });
    if (error) {
      button.disabled = false;
      root.DokeToast?.error?.('Não foi possível concluir. Tente novamente.');
      return;
    }
    render();
  }

  root.KontratAdminPublicationReports = Object.freeze({ render });
  document.addEventListener('doke:route-ready', render);
  render();
})(window);
