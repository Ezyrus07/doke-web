/* Faixa "Produtos" do início. Sem nada à venda, ela não aparece. */
(function (root) {
  'use strict';

  async function render() {
    const track = document.querySelector('[data-home-products-track]');
    const api = root.DokeSupabase?.getClient();
    if (!track || !api || track.dataset.loaded) return;
    track.dataset.loaded = 'true';
    try {
      const { data, error } = await root.KontratStoreCard.onSale(api).order('created_at', { ascending: false }).limit(10);
      if (error) throw error;
      if (!data.length) return;
      const urls = await root.KontratProfileProducts.signedUrls(api, data);
      track.replaceChildren(...data.map((row) => root.KontratStoreCard.create(row, urls)));
      track.closest('[data-home-products]').hidden = false;
    } catch (error) {
      console.warn('[DokeHome:products]', error);
    }
  }

  // A navegação interna troca o conteúdo sem recarregar; o aviso dos anúncios cobre a volta ao Início.
  document.addEventListener('doke:home-services-rendered', render);
  render();
})(window);
