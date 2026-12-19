/* "Profissionais em destaque": perfis reais. Sem nenhum para mostrar, a seção sai da tela. */
(function (root) {
  'use strict';

  async function render() {
    const track = document.querySelector('[data-home-list="professionals"]');
    if (!track || track.dataset.loaded) return;
    track.dataset.loaded = 'true';
    let people = [];
    try {
      people = await root.DokeFollowsRepository.searchProfessionals('', 8);
    } catch (error) {
      console.warn('[DokeHome:professionals]', error);
    }
    if (people.length) track.replaceChildren(...people.map(root.DokeProfessionalCard.create));
    else track.closest('[data-home-list-region="professionals"]')?.remove();
  }

  // A navegação interna troca o conteúdo sem recarregar; o aviso dos anúncios cobre a volta ao Início.
  document.addEventListener('doke:home-services-rendered', render);
  render();
})(window);
