/* Faixa "Produtos": no início, o que há de novo; na busca, o que combina com o termo; no anúncio de serviço,
   o que a mesma pessoa vende. Sem nada, não aparece. */
(function (root) {
  'use strict';

  let seller = '';

  // O início tem duas faixas: à venda e para alugar.
  function render() {
    document.querySelectorAll('[data-home-products-track]').forEach(fill);
  }

  async function fill(track) {
    const api = root.DokeSupabase?.getClient();
    if (!api) return;
    const section = track.closest('[data-home-products]');
    const searching = section.hasAttribute('data-products-search');
    const params = new URLSearchParams(root.location.search);
    // % e _ são curingas na busca: quem digita quer o texto mesmo.
    const term = searching ? String(params.get('q') || '').trim().replace(/[\\%_]/g, '\\$&') : '';
    // Na busca de profissionais ou publicações, produto não entra.
    const bySeller = section.hasAttribute('data-products-seller');
    const wanted = bySeller ? Boolean(seller) : !searching || (term && ['', 'services'].includes(params.get('type') || ''));
    const key = wanted ? 'q:' + term + (bySeller ? seller : '') : 'none';
    if (track.dataset.loaded === key) return;
    track.dataset.loaded = key;
    section.hidden = true;
    if (!wanted) return;
    try {
      let query = root.KontratStoreCard.onSale(api);
      // Na busca e no anúncio, vendas e aluguéis seguem juntos.
      if (section.dataset.productsMode) query = query.eq('mode', section.dataset.productsMode);
      if (term) query = query.ilike('name', '%' + term + '%');
      if (bySeller) query = query.eq('seller_id', seller);
      const { data, error } = await query.order('created_at', { ascending: false }).limit(10);
      if (error) throw error;
      if (!data.length) return;
      const urls = await root.KontratProfileProducts.signedUrls(api, data);
      if (track.dataset.loaded !== key) return;
      track.replaceChildren(...data.map((row) => root.KontratStoreCard.create(row, urls)));
      const profile = section.querySelector('[data-products-profile]');
      if (profile) profile.href = 'perfil.html?id=' + encodeURIComponent(seller) + '#profile-products';
      section.hidden = false;
    } catch (error) {
      console.warn('[KontratProducts:row]', error);
    }
  }

  // A navegação interna troca o conteúdo sem recarregar; estes avisos cobrem a volta e a nova busca.
  document.addEventListener('doke:home-services-rendered', render);
  document.addEventListener('doke:search-server-page-rendered', render);
  document.addEventListener('doke:route-ready', render);
  document.addEventListener('doke:detail-ad-hydrated', (event) => {
    const service = event.detail?.service;
    seller = String(service?.professionalId || service?.providerId || service?.ownerId || '');
    render();
  });
  render();
})(window);
