// Publicação aberta: foto à esquerda, comentários ao lado (embaixo no celular).
(function (root) {
  'use strict';

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function photoTabs(image, post) {
    const tabs = element('div', 'doke-publication-modal__photos');
    post.photos.forEach((url, index) => {
      const tab = element('button', '', post.before_after ? ['Antes', 'Depois'][index] : String(index + 1));
      tab.type = 'button';
      tab.setAttribute('aria-label', post.before_after ? tab.textContent : 'Foto ' + (index + 1));
      tab.setAttribute('aria-pressed', String(index === 0));
      tab.addEventListener('click', () => {
        image.src = url;
        [...tabs.children].forEach(other => other.setAttribute('aria-pressed', String(other === tab)));
      });
      tabs.append(tab);
    });
    return tabs;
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
      if (post.photos?.length > 1) media.append(photoTabs(image, post));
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
    showLike(caption, author, repository, post.id);
    showReport(caption, repository, post.id, ownerId);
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

  // Fica escondido até o total chegar; se o banco não responder, não aparece.
  async function showLike(caption, author, repository, postId) {
    let state;
    try { state = await repository.likes(postId); } catch { return; }
    const button = element('button', 'doke-publication-modal__like');
    button.type = 'button';
    const total = element('span');
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 8.6c0 5.4-8.8 10.2-8.8 10.2S3.2 14 3.2 8.6A4.7 4.7 0 0 1 12 6.2a4.7 4.7 0 0 1 8.8 2.4Z"></path></svg>';
    button.append(total);
    const paint = () => {
      total.textContent = state.total;
      button.setAttribute('aria-pressed', String(state.liked));
      button.setAttribute('aria-label', (state.liked ? 'Descurtir' : 'Curtir') + ', ' + state.total + ' no total');
    };
    button.addEventListener('click', async () => {
      if (!await repository.viewerId()) {
        root.location.assign('auth/login.html?next=' + encodeURIComponent(root.location.pathname + root.location.search));
        return;
      }
      button.disabled = true;
      try {
        await repository.setLike(postId, !state.liked);
        state = await repository.likes(postId);
        paint();
      } catch { /* mantém o que o banco confirmou por último */ }
      button.disabled = false;
    });
    paint();
    author.after(button);
  }

  async function showReport(caption, repository, postId, ownerId) {
    if (await repository.viewerId().catch(() => ownerId) === ownerId) return;
    const button = element('button', 'doke-publication-modal__report', 'Denunciar');
    button.type = 'button';
    button.addEventListener('click', async () => {
      if (!await repository.viewerId()) {
        root.location.assign('auth/login.html?next=' + encodeURIComponent(root.location.pathname + root.location.search));
        return;
      }
      const reason = await root.DokeDialog.prompt('A equipe da Kontrat vai analisar.', '', {
        title: 'Denunciar publicação', label: 'Motivo', required: true, maxLength: 300, confirmText: 'Enviar'
      });
      if (!reason) return;
      if (reason.trim().length < 3) { root.DokeToast?.error?.('Escreva o motivo.'); return; }
      try {
        await repository.report(postId, reason.trim());
        button.textContent = 'Denúncia enviada';
        button.disabled = true;
      } catch {
        root.DokeToast?.error?.('Não foi possível denunciar. Tente novamente.');
      }
    });
    caption.append(button);
  }

  root.DokePublicationModal = Object.freeze({ open });
})(window);
