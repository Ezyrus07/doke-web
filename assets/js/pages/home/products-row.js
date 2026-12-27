/* Faixa "Produtos": no início, o que há de novo; na busca, o que combina com o termo. Sem nada, não aparece. */
(function (root) {
  'use strict';

  async function render() {
    const track = document.querySelector('[data-home-products-track]');
    const api = root.DokeSupabase?.getClient();
    if (!track || !api) return;
    const section = track.closest('[data-home-products]');
    const searching = section.hasAttribute('data-products-search');
    const params = new URLSearchParams(root.location.search);
    // % e _ são curingas na busca: quem digita quer o texto mesmo.
    const term = searching ? String(params.get('q') || '').trim().replace(/[\\%_]/g, '\\$&') : '';
    // Na busca de profissionais ou publicações, produto não entra.
    const wanted = !searching || (term && ['', 'services'].includes(params.get('type') || ''));
    const key = wanted ? 'q:' + term : 'none';
    if (track.dataset.loaded === key) return;
    track.dataset.loaded = key;
    section.hidden = true;
    if (!wanted) return;
    try {
      let query = root.KontratStoreCard.onSale(api);
      if (term) query = query.ilike('name', '%' + term + '%');
      const { data, error } = await query.order('created_at', { ascending: false }).limit(10);
      if (error) throw error;
      if (!data.length) return;
      const urls = await root.KontratProfileProducts.signedUrls(api, data);
      if (track.dataset.loaded !== key) return;
      track.replaceChildren(...data.map((row) => root.KontratStoreCard.create(row, urls)));
      section.hidden = false;
    } catch (error) {
      console.warn('[KontratProducts:row]', error);
    }
  }

  // A navegação interna troca o conteúdo sem recarregar; estes avisos cobrem a volta e a nova busca.
  document.addEventListener('doke:home-services-rendered', render);
  document.addEventListener('doke:search-server-page-rendered', render);
  document.addEventListener('doke:route-ready', render);
  render();
})(window);
