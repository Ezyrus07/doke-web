// Publicação aberta: só a foto; os comentários abrem ao lado (embaixo no celular) quando pedidos.
(function (root) {
  'use strict';

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function skeleton(className) {
    const node = element('span', 'doke-skeleton-line ' + className);
    node.setAttribute('aria-hidden', 'true');
    return node;
  }

  const RATES = [1, 1.5, 2];
  let rate = 1;

  // Um toque no símbolo troca a velocidade, e vale para o próximo vídeo também.
  // Segurar no vídeo acelera para 2x só enquanto o dedo está ali.
  function speedButton(video, className, iconClass) {
    const button = element('button', className);
    button.type = 'button';
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6.5v11l7.5-5.5L4 6.5Z"></path><path d="M12.5 6.5v11L20 12l-7.5-5.5Z"></path></svg>';
    if (iconClass) {
      const icon = element('span', iconClass);
      icon.append(button.firstChild);
      button.append(icon);
    }
    const label = element('span');
    button.append(label);
    let held = false;
    let timer;
    let start;
    let swallow = false;
    const paint = () => {
      const now = held ? 2 : rate;
      const text = String(now).replace('.', ',') + 'x';
      video.defaultPlaybackRate = video.playbackRate = now;
      // Na velocidade normal fica só o símbolo.
      label.textContent = now === 1 ? '' : text;
      button.setAttribute('aria-label', 'Velocidade do vídeo: ' + text);
    };
    button.addEventListener('click', () => {
      rate = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
      paint();
    });
    const release = () => {
      clearTimeout(timer);
      if (!held) return false;
      held = false;
      paint();
      return true;
    };
    video.addEventListener('pointerdown', event => {
      // A barra de controles do vídeo continua só dela.
      if (event.button !== 0 || video.paused || (video.controls && event.offsetY > video.clientHeight - 60)) return;
      start = { x: event.clientX, y: event.clientY };
      timer = setTimeout(() => { held = true; paint(); }, 350);
    });
    video.addEventListener('pointermove', event => {
      if (!held && start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) clearTimeout(timer);
    });
    // Soltar depois de segurar não pausa nem conta como toque para curtir.
    video.addEventListener('pointerup', event => {
      if (!release()) return;
      event.stopPropagation();
      swallow = true;
      setTimeout(() => { swallow = false; }, 50);
    });
    video.addEventListener('pointercancel', release);
    video.addEventListener('pointerleave', release);
    video.addEventListener('click', event => {
      if (!swallow) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    video.addEventListener('contextmenu', event => event.preventDefault());
    video.addEventListener('play', paint);
    paint();
    return button;
  }

  // O enquadramento escolhido é aplicado na exibição; o arquivo não é recortado.
  function player(post) {
    const video = element('video', 'doke-publication-modal__video');
    video.controls = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.poster = post.photo || '';
    video.src = post.video;
    playRange(video, post);
    const [format, x, y] = String(post.video_frame || '').split('/');
    if (Number(format)) {
      video.setAttribute('data-framed', '');
      video.style.aspectRatio = format;
      video.style.objectPosition = x + '% ' + y + '%';
    }
    return video;
  }

  function photoTabs(image, post) {
    const tabs = element('div', 'doke-publication-modal__photos');
    post.photos.forEach((url, index) => {
      const tab = element('button', '', String(index + 1));
      tab.type = 'button';
      tab.setAttribute('aria-label', 'Foto ' + (index + 1));
      tab.setAttribute('aria-pressed', String(index === 0));
      tab.addEventListener('click', () => {
        image.src = url;
        [...tabs.children].forEach(other => other.setAttribute('aria-pressed', String(other === tab)));
      });
      tabs.append(tab);
    });
    return tabs;
  }

  // As duas fotos no mesmo lugar: à esquerda da divisória aparece o antes, à direita o depois.
  function compare(post) {
    const box = element('div', 'doke-publication-modal__compare');
    const [after, before] = [post.photos[1], post.photos[0]].map((url, index) => {
      const image = element('img');
      image.alt = index ? 'Antes do trabalho' : 'Depois do trabalho';
      image.draggable = false;
      box.append(image);
      root.DokeProfessionalPortfolio.showWhenLoaded(image, url, 'doke-publication-modal__loading');
      return image;
    });
    before.className = 'doke-publication-modal__before';
    const range = element('input');
    range.type = 'range';
    range.min = 0;
    range.max = 100;
    range.setAttribute('aria-label', 'Arraste para comparar o antes e o depois');
    const tabs = element('div', 'doke-publication-modal__photos');
    const buttons = [['Antes', 100], ['Depois', 0]].map(([label, value]) => {
      const button = element('button', '', label);
      button.type = 'button';
      button.addEventListener('click', () => show(value));
      tabs.append(button);
      return [button, value];
    });
    function show(value) {
      const cut = Math.max(0, Math.min(100, Math.round(value)));
      box.style.setProperty('--cut', cut + '%');
      range.value = cut;
      buttons.forEach(([button, full]) => button.setAttribute('aria-pressed', String(cut === full)));
    }
    range.addEventListener('input', () => show(Number(range.value)));
    // Com o mouse basta passar por cima.
    box.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse' || event.target.closest('button')) return;
      const bounds = box.getBoundingClientRect();
      show((event.clientX - bounds.left) / bounds.width * 100);
    });
    box.append(element('span', 'doke-publication-modal__divider'), range, tabs);
    show(50);
    return box;
  }

  function open(post, { ownerId, trigger } = {}) {
    if (document.querySelector('.doke-publication-modal[open]')) return;
    const repository = root.DokePublicationCommentsRepository;
    const dialog = element('dialog', 'doke-publication-modal');
    dialog.setAttribute('aria-label', 'Publicação');

    const media = element('figure', 'doke-publication-modal__media');
    if (post.video) {
      const video = player(post);
      media.append(video, speedButton(video, 'doke-publication-modal__speed'));
    } else if (post.before_after && post.photos?.length === 2) {
      media.append(compare(post));
    } else if (post.photo) {
      const image = element('img');
      image.alt = 'Foto do trabalho publicado';
      media.append(image);
      root.DokeProfessionalPortfolio.showWhenLoaded(image, post.photo, 'doke-publication-modal__loading');
      if (post.photos?.length > 1) media.append(photoTabs(image, post));
    }
    const caption = element('figcaption', 'doke-publication-modal__caption');
    const author = element('div', 'doke-publication-modal__author');
    const text = fillWithTags(element('p', 'doke-publication-modal__text'), post.description, post.video ? 'workers' : 'publications');
    const more = element('button', 'doke-publication-modal__more', 'ver mais');
    more.type = 'button';
    more.setAttribute('aria-expanded', 'false');
    more.addEventListener('click', () => {
      const expanded = text.toggleAttribute('data-expanded');
      more.textContent = expanded ? 'ver menos' : 'ver mais';
      more.setAttribute('aria-expanded', String(expanded));
    });
    // Cada bloco que vem do banco tem o seu lugar já reservado, com esqueleto até chegar.
    author.append(skeleton('doke-publication-modal__skeleton-avatar'), skeleton('doke-publication-modal__skeleton-name'));
    const actions = element('div', 'doke-publication-modal__actions');
    const likeSlot = element('div');
    const quoteSlot = element('div');
    const reportSlot = element('div');
    actions.setAttribute('aria-busy', 'true');
    // O esqueleto tem o formato do que vem: curtir, comentar, compartilhar e o orçamento.
    actions.append(...['like', 'comments', 'share', 'quote'].map(part =>
      skeleton('doke-publication-modal__skeleton-action doke-publication-modal__skeleton-action--' + part)),
      likeSlot, quoteSlot, reportSlot);
    const toggle = element('button', 'doke-publication-modal__open-comments');
    toggle.type = 'button';
    toggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-8.7 8.2 9.2 9.2 0 0 1-3.7-.8L3 20l1.4-4.8A8 8 0 0 1 3.6 12a8.4 8.4 0 0 1 8.7-8.2 8.4 8.4 0 0 1 8.7 7.7Z"></path></svg>';
    toggle.setAttribute('aria-label', 'Comentários');
    toggle.addEventListener('click', () => dialog.toggleAttribute('data-comments'));
    const send = element('button', 'doke-publication-modal__share');
    send.type = 'button';
    send.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 2 11 13"></path><path d="m22 2-7 20-4-9-9-4 20-7Z"></path></svg>';
    send.setAttribute('aria-label', 'Compartilhar');
    send.addEventListener('click', () => share(post));
    actions.append(toggle, send);
    const close = element('button', 'doke-publication-modal__close doke-close-button doke-icon-btn doke-icon-btn--flat');
    close.type = 'button';
    close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>';
    close.setAttribute('aria-label', 'Fechar');
    close.addEventListener('click', () => dialog.close());
    // Quem publicou e o ✕, fora da foto. O foco entra na janela, sem marcar botão nenhum.
    dialog.tabIndex = -1;
    const head = element('div', 'doke-publication-modal__head');
    head.append(author, close);
    media.prepend(head);
    caption.append(text, more, actions);
    media.append(caption);

    const panel = element('aside', 'doke-publication-modal__comments');
    dialog.append(media, panel);
    document.body.append(dialog);
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => {
      dialog.remove();
      trigger?.focus({ preventScroll: true });
    }, { once: true });
    likeOnDoubleTap(media, dialog);
    dialog.showModal();
    dialog.focus({ preventScroll: true });
    // Só oferece “ver mais” quando o texto foi mesmo cortado; a medida exige a janela aberta.
    more.hidden = text.scrollHeight <= text.clientHeight;

    showAuthor(author, repository, post, ownerId);
    // Quem publicou não pede orçamento a si mesmo: o lugar dele nem é reservado.
    repository.viewerId().then(id => actions.toggleAttribute('data-own', id === ownerId)).catch(() => {});
    // As ações aparecem juntas, sempre na mesma ordem.
    Promise.allSettled([
      showLike(likeSlot, repository, post.id),
      showQuote(quoteSlot, repository, ownerId),
      showReport(reportSlot, repository, post.id, ownerId)
    ]).then(() => actions.removeAttribute('aria-busy'));
    // O painel aparece na hora; quem está vendo é descoberto junto com os comentários.
    const source = {
      ownerId, viewerId: '',
      load: async () => {
        source.viewerId = await repository.viewerId().catch(() => '');
        return repository.list(post.id);
      },
      add: (text, parentId) => repository.add(post.id, text, parentId),
      like: (id, liked) => repository.likeComment(id, liked),
      remove: id => repository.remove(id)
    };
    // O ✕ dos comentários volta para a foto.
    root.DokeCommentPanel.mount(panel, source, { onClose: () => dialog.removeAttribute('data-comments') });
  }

  async function showAuthor(node, repository, post, ownerId) {
    let person;
    try { person = (await repository.people([ownerId])).get(ownerId); } catch { person = undefined; }
    const copy = element('div', 'doke-publication-modal__author-copy');
    copy.append(element('strong', '', person?.name || 'Profissional'));
    if (post.published_at) {
      copy.append(element('span', '', new Date(post.published_at).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' })));
    }
    node.replaceChildren(root.DokeCommentPanel.avatar(person || { name: 'Profissional' }), copy);
    // No próprio perfil o link não leva a lugar nenhum.
    if (!/\/perfil(-profissional)?\.html$/.test(root.location.pathname)) {
      const link = element('a', 'doke-publication-modal__profile', 'Ver perfil');
      link.href = 'perfil.html?id=' + encodeURIComponent(ownerId);
      node.append(link);
    }
  }

  // Sem anúncio publicado não há o que orçar, e o próprio dono não pede a si mesmo.
  async function showQuote(slot, repository, ownerId) {
    let serviceId = '';
    try {
      if (await repository.viewerId() !== ownerId) serviceId = await repository.quotableService(ownerId);
    } catch { return; }
    if (!serviceId) return;
    const link = element('a', 'doke-btn doke-btn--primary doke-publication-modal__quote', 'Pedir orçamento');
    link.href = 'detalhe-anuncio.html?id=' + encodeURIComponent(serviceId) + '&orcamento=1';
    slot.append(link);
  }

  // O coração aparece na hora; o total chega depois.
  // iconClass: onde a curtida divide a coluna com outros botões, o coração usa o mesmo círculo deles.
  function holdLike(slot, iconClass) {
    const held = slot.querySelector('.doke-publication-modal__like');
    if (held) return held;
    const button = element('button', 'doke-publication-modal__like');
    button.type = 'button';
    const total = element('span');
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 8.6c0 5.4-8.8 10.2-8.8 10.2S3.2 14 3.2 8.6A4.7 4.7 0 0 1 12 6.2a4.7 4.7 0 0 1 8.8 2.4Z"></path></svg>';
    if (iconClass) {
      const icon = element('span', iconClass);
      icon.append(button.firstChild);
      button.classList.add('worker-preview__action');
      button.append(icon);
    }
    // O espaço do total já fica reservado, para nada pular quando ele chega.
    total.textContent = '\u00a0';
    button.append(total);
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', 'Curtir');
    slot.append(button);
    return button;
  }

  // Se o banco não responder, o coração sai.
  async function showLike(slot, repository, postId, iconClass) {
    const button = holdLike(slot, iconClass);
    const total = button.lastElementChild;
    let state;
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
      // Lido antes de esperar: dois toques antes do total chegar continuam curtindo, sem descurtir.
      const wanted = button.getAttribute('aria-pressed') !== 'true';
      button.disabled = true;
      try {
        await ready;
        await repository.setLike(postId, wanted);
        state = await repository.likes(postId);
        paint();
      } catch { /* mantém o que o banco confirmou por último */ }
      button.disabled = false;
    });
    const ready = repository.likes(postId).then(answer => { state = answer; paint(); });
    try { await ready; } catch { button.remove(); }
  }

  const REPORT_REASONS = [
    'Conteúdo ofensivo ou impróprio',
    'Golpe ou propaganda enganosa',
    'Foto ou vídeo copiado de outra pessoa',
    'Mostra alguém sem autorização',
    'Violência ou algo perigoso'
  ];

  async function showReport(slot, repository, postId, ownerId) {
    if (await repository.viewerId().catch(() => ownerId) === ownerId) return;
    const button = element('button', 'doke-publication-modal__report', 'Denunciar');
    button.type = 'button';
    button.addEventListener('click', async () => {
      if (!await repository.viewerId()) {
        root.location.assign('auth/login.html?next=' + encodeURIComponent(root.location.pathname + root.location.search));
        return;
      }
      const reason = await root.DokeDialog.prompt('A equipe da Kontrat vai analisar.', '', {
        title: 'Denunciar publicação', label: 'Conte o que aconteceu', required: true, maxLength: 300, confirmText: 'Enviar',
        choices: REPORT_REASONS, otherChoice: 'Outro motivo'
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
    slot.append(button);
  }

  // Dois toques (ou cliques) seguidos curtem, com um coração onde a pessoa tocou.
  // Medido à mão porque o iPhone nem sempre avisa o duplo clique.
  function likeOnDoubleTap(surface, scope) {
    let down;
    let last;
    surface.addEventListener('pointerdown', event => { down = { x: event.clientX, y: event.clientY }; });
    surface.addEventListener('pointerup', event => {
      const moved = !down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 10;
      if (event.button !== 0 || moved || event.target.closest('button, a, figcaption, .doke-publication-modal__head')) { last = undefined; return; }
      const again = last && event.timeStamp - last.time < 350 && Math.hypot(event.clientX - last.x, event.clientY - last.y) < 30;
      last = again ? undefined : { time: event.timeStamp, x: event.clientX, y: event.clientY };
      const like = again && scope.querySelector('.doke-publication-modal__like');
      if (!like) return;
      if (like.getAttribute('aria-pressed') !== 'true') like.click();
      const bounds = surface.getBoundingClientRect();
      const burst = element('span', 'doke-publication-modal__burst');
      burst.setAttribute('aria-hidden', 'true');
      burst.innerHTML = like.querySelector('svg').outerHTML;
      burst.style.left = event.clientX - bounds.left + 'px';
      burst.style.top = event.clientY - bounds.top + 'px';
      burst.addEventListener('animationend', () => burst.remove());
      surface.append(burst);
    });
  }

  // Toca só o trecho que quem publicou escolheu (quarta parte do video_frame).
  function playRange(video, post) {
    const [start, end] = String(post.video_frame || '').split('/')[3]?.split('-').map(Number) || [];
    if (!(end > start)) return;
    video.addEventListener('timeupdate', () => {
      if (video.currentTime >= end || video.currentTime < start - 0.3) video.currentTime = start;
    });
  }

  // Cada #palavra da descrição abre a busca com ela.
  function fillWithTags(node, value, type) {
    node.replaceChildren(...String(value || '').split(/(#[\p{L}\p{N}_]+)/u).filter(Boolean).map(part => {
      if (!/^#[\p{L}\p{N}_]+$/u.test(part)) return part;
      const link = element('a', 'doke-publication-modal__tag', part);
      link.href = 'resultados.html?type=' + type + '&q=' + encodeURIComponent(part);
      return link;
    }));
    return node;
  }

  // Publicação e worker mandam o mesmo link, pelo menu de compartilhar do aparelho.
  async function share(post) {
    const url = new URL('inicio.html?publicacao=' + encodeURIComponent(post.id), root.location.href).href;
    try {
      if (root.navigator.share) await root.navigator.share({ url });
      else {
        await root.navigator.clipboard.writeText(url);
        root.DokeToast?.success?.('Link copiado');
      }
    } catch (error) {
      // Quem cancela o compartilhamento não vê erro.
      if (error?.name !== 'AbortError') root.DokeToast?.error?.('Não deu para compartilhar o link.');
    }
  }

  // Curtir, orçamento e denúncia, para o visualizador de vídeos.
  // Quem tem coluna de botões ao lado passa likeSlot, e o coração vai para lá.
  function mountActions(container, post, likeSlot) {
    const repository = root.DokePublicationCommentsRepository;
    const [like, quote, report] = [element('div'), element('div'), element('div')];
    // Quem já reservou o coração no lugar dele continua com o mesmo botão.
    const reserved = likeSlot?.querySelector('.doke-publication-modal__like');
    if (!reserved) (likeSlot || container).append(like);
    container.append(quote, report);
    // No vídeo, o orçamento guarda o lugar enquanto o banco não responde.
    const held = [];
    if (likeSlot) {
      held.push(skeleton('doke-publication-modal__quote doke-publication-modal__skeleton-quote'));
      quote.append(held[0]);
      repository.viewerId().then(id => { if (id === post.professional_id) held[0].remove(); }).catch(() => {});
    }
    return Promise.allSettled([
      showLike(reserved ? likeSlot : like, repository, post.id, likeSlot && 'worker-preview__action-icon'),
      showQuote(quote, repository, post.professional_id).finally(() => held[0]?.remove()),
      showReport(report, repository, post.id, post.professional_id)
    ]);
  }

  root.DokePublicationModal = Object.freeze({ open, mountActions, holdLike, speedButton, likeOnDoubleTap, share, playRange, fillWithTags });
})(window);
