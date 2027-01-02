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

  // Reinicia a animação mesmo em cliques seguidos.
  function play(node, name) {
    if (!node) return;
    node.classList.remove(name);
    void node.offsetWidth;
    node.classList.add(name);
    node.addEventListener('animationend', () => node.classList.remove(name), { once: true });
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
    root.DokeFollowList?.bind(ownerId);
    try {
      const [viewer, following] = await Promise.all([repository.viewerId(), repository.listFollowing(), paintCounts(ownerId)]);
      if (current !== ownerId) return;
      // No próprio perfil não há a quem seguir.
      button.hidden = viewer === ownerId;
      paint(button, Boolean(following?.includes(ownerId)));
      button.disabled = false;
      button.removeAttribute('title');
      let saving = false;
      button.onclick = async () => {
        if (!viewer) return root.DokeDialog?.askLogin('Entre na sua conta para seguir.');
        if (saving) return;
        saving = true;
        // Muda na hora e volta atrás se o servidor recusar; desativar o botão fazia ele piscar.
        const next = button.getAttribute('aria-pressed') !== 'true';
        paint(button, next);
        if (next) play(button, 'is-celebrating');
        try {
          await repository.setFollowing(ownerId, next);
          await paintCounts(ownerId);
          play(find('[data-public-stat="followers"] dd'), 'is-bumping');
        } catch (error) {
          console.warn('[DokeFollow]', error);
          paint(button, !next);
          toast('Não foi possível salvar agora. Tente novamente.');
        } finally {
          saving = false;
        }
      };
    } catch (error) {
      console.warn('[DokeFollow]', error);
    }
  }

  root.DokeFollowButton = Object.freeze({ show });
})(window);
