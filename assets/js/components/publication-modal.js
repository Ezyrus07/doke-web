// Publicação aberta: foto à esquerda, comentários ao lado (embaixo no celular).
(function (root) {
  'use strict';

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function open(post, { ownerId, trigger } = {}) {
    if (document.querySelector('.doke-publication-modal[open]')) return;
    const repository = root.DokePublicationCommentsRepository;
    const dialog = element('dialog', 'doke-publication-modal');
    dialog.setAttribute('aria-label', 'Publicação');

    const media = element('figure', 'doke-publication-modal__media');
    if (post.photo) {
      const image = element('img');
      image.src = post.photo;
      image.alt = 'Foto do trabalho publicado';
      media.append(image);
    }
    const caption = element('figcaption', 'doke-publication-modal__caption');
    const author = element('div', 'doke-publication-modal__author');
    const text = element('p', 'doke-publication-modal__text', post.description);
    const more = element('button', 'doke-publication-modal__more', 'ver mais');
    more.type = 'button';
    more.setAttribute('aria-expanded', 'false');
    more.addEventListener('click', () => {
      const expanded = text.toggleAttribute('data-expanded');
      more.textContent = expanded ? 'ver menos' : 'ver mais';
      more.setAttribute('aria-expanded', String(expanded));
    });
    caption.append(text, more, author);
    media.append(caption);

    const panel = element('aside', 'doke-publication-modal__comments');
    dialog.append(media, panel);
    document.body.append(dialog);
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => {
      dialog.remove();
      trigger?.focus({ preventScroll: true });
    }, { once: true });
    dialog.showModal();
    // Só oferece “ver mais” quando o texto foi mesmo cortado; a medida exige a janela aberta.
    more.hidden = text.scrollHeight <= text.clientHeight;

    showAuthor(author, repository, post, ownerId);
    showQuote(caption, repository, ownerId);
    repository.viewerId().catch(() => '').then(viewerId => root.DokeCommentPanel.mount(panel, {
      viewerId, ownerId,
      load: () => repository.list(post.id),
      add: text => repository.add(post.id, text),
      remove: id => repository.remove(id)
    }, { onClose: () => dialog.close() }));
  }

  async function showAuthor(node, repository, post, ownerId) {
    let person;
    try { person = (await repository.people([ownerId])).get(ownerId); } catch { person = undefined; }
    const copy = element('div', 'doke-publication-modal__author-copy');
    copy.append(element('strong', '', person?.name || 'Profissional'));
    if (post.published_at) {
      copy.append(element('span', '', new Date(post.published_at).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' })));
    }
    node.append(root.DokeCommentPanel.avatar(person || { name: 'Profissional' }), copy);
    // No próprio perfil o link não leva a lugar nenhum.
    if (!/\/perfil(-profissional)?\.html$/.test(root.location.pathname)) {
      const link = element('a', 'doke-publication-modal__profile', 'Ver perfil');
      link.href = 'perfil.html?id=' + encodeURIComponent(ownerId);
      node.append(link);
    }
  }

  // Sem anúncio publicado não há o que orçar, e o próprio dono não pede a si mesmo.
  async function showQuote(caption, repository, ownerId) {
    let serviceId = '';
    try {
      if (await repository.viewerId() !== ownerId) serviceId = await repository.quotableService(ownerId);
    } catch { return; }
    if (!serviceId) return;
    const link = element('a', 'doke-btn doke-btn--primary doke-publication-modal__quote', 'Pedir orçamento');
    link.href = 'detalhe-anuncio.html?id=' + encodeURIComponent(serviceId) + '&orcamento=1';
    caption.append(link);
  }

  root.DokePublicationModal = Object.freeze({ open });
})(window);
