/* Botão Seguir e contagens do perfil público. */
(function (root) {
  'use strict';

  const find = (selector) => document.querySelector(selector);
  const toast = (message) => root.DokeToast?.error?.(message);
  let current = '';

  async function paintCounts(ownerId) {
    const counts = await root.DokeFollowsRepository.counts(ownerId);
    if (current !== ownerId) return;
    ['followers', 'following'].forEach((key) => {
      const node = find('[data-public-stat="' + key + '"] dd');
      if (node) node.textContent = String(counts[key]);
    });
  }

  function paint(button, following) {
    button.textContent = following ? 'Seguindo' : 'Seguir';
    button.setAttribute('aria-pressed', String(following));
  }

  async function show(ownerId) {
    const button = find('[data-profile-social-action]');
    const repository = root.DokeFollowsRepository;
    if (!button || !ownerId || !repository) return;
    current = ownerId;
    try {
      const [viewer, following] = await Promise.all([repository.viewerId(), repository.listFollowing(), paintCounts(ownerId)]);
      if (current !== ownerId) return;
      // No próprio perfil não há a quem seguir.
      button.hidden = viewer === ownerId;
      paint(button, Boolean(following?.includes(ownerId)));
      button.disabled = false;
      button.removeAttribute('title');
      button.onclick = async () => {
        if (!viewer) return toast('Entre na sua conta para seguir.');
        const next = button.getAttribute('aria-pressed') !== 'true';
        button.disabled = true;
        try {
          await repository.setFollowing(ownerId, next);
          paint(button, next);
          await paintCounts(ownerId);
        } catch (error) {
          console.warn('[DokeFollow]', error);
          toast('Não foi possível salvar agora. Tente novamente.');
        } finally {
          button.disabled = false;
        }
      };
    } catch (error) {
      console.warn('[DokeFollow]', error);
    }
  }

  root.DokeFollowButton = Object.freeze({ show });
})(window);
