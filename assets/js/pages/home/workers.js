// Workers: os vídeos publicados pelos profissionais, em cartões e no visualizador vertical.
window.DokeHomeWorkers = (() => {
  'use strict';

  const icon = paths => '<svg viewBox="0 0 24 24" aria-hidden="true">' + paths + '</svg>';
  const icons = {
    comment: icon('<path d="M21 11.5a8.4 8.4 0 0 1-8.7 8.2 9.2 9.2 0 0 1-3.7-.8L3 20l1.4-4.8A8 8 0 0 1 3.6 12a8.4 8.4 0 0 1 8.7-8.2 8.4 8.4 0 0 1 8.7 7.7Z"></path>'),
    share: icon('<path d="M22 2 11 13"></path><path d="m22 2-7 20-4-9-9-4 20-7Z"></path>'),
    soundOn: icon('<path d="M11 5 6 9H3v6h3l5 4V5Z"></path><path d="M15.5 8.5a5 5 0 0 1 0 7"></path><path d="M18.5 5.5a9 9 0 0 1 0 13"></path>'),
    soundOff: icon('<path d="M11 5 6 9H3v6h3l5 4V5Z"></path><path d="m16 9 5 6"></path><path d="m21 9-5 6"></path>')
  };
  let closeViewer = () => {};

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  // Nomes e fotos dos autores; sem resposta, o cartão sai com "Profissional".
  async function people(posts) {
    try {
      return await window.DokePublicationCommentsRepository.people([...new Set(posts.map(post => post.professional_id))]);
    } catch {
      return new Map();
    }
  }

  const nameOf = (authors, post) => authors.get(post.professional_id)?.name || 'Profissional';

  const shimmer = () => element('span', 'doke-skeleton-line video-card__loading');

  function skeleton() {
    const article = element('article', 'video-card doke-card doke-worker-card doke-media-card');
    article.setAttribute('aria-hidden', 'true');
    article.append(shimmer());
    return article;
  }

  function card(post, posts, authors) {
    const article = element('article', 'video-card doke-card doke-worker-card doke-media-card');
    article.dataset.workerId = post.id;
    article.setAttribute('role', 'button');
    article.setAttribute('tabindex', '0');
    article.setAttribute('aria-haspopup', 'dialog');
    article.setAttribute('aria-label', 'Abrir vídeo: ' + post.description);

    const poster = element('img', 'video-card__poster');
    poster.alt = '';
    poster.loading = 'lazy';
    // O carregamento cobre o cartão até a capa chegar (ou falhar).
    let loading = null;
    if (post.photo) {
      loading = shimmer();
      const reveal = () => loading.remove();
      poster.addEventListener('load', reveal, { once: true });
      poster.addEventListener('error', reveal, { once: true });
      poster.src = post.photo;
    }
    const preview = element('video', 'video-card__preview');
    preview.muted = preview.loop = preview.playsInline = true;
    preview.preload = 'none';
    preview.setAttribute('aria-hidden', 'true');
    window.DokePublicationModal?.playRange(preview, post);

    const content = element('div', 'video-card__content');
    const identity = element('div', 'video-card__identity');
    const text = element('div', 'video-card__text');
    text.append(element('strong', '', nameOf(authors, post)), element('span', '', post.description));
    const avatar = window.DokeCommentPanel.avatar(authors.get(post.professional_id) || { name: 'Profissional' });
    avatar.classList.add('video-card__avatar');
    identity.append(avatar, text);
    content.append(identity);
    article.append(preview, poster, content);
    if (loading) article.append(loading);

    const play = () => {
      if (!preview.src) preview.src = post.video;
      preview.play().then(() => article.classList.add('is-previewing')).catch(() => {});
    };
    const stop = () => { preview.pause(); article.classList.remove('is-previewing'); };
    article.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') play(); });
    article.addEventListener('pointerleave', stop);
    const show = () => { stop(); open(posts, post.id, article, authors); };
    article.addEventListener('click', show);
    article.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      show();
    });
    return article;
  }

  function actionButton(label, glyph) {
    const button = element('button', 'worker-preview__action');
    button.type = 'button';
    button.setAttribute('aria-label', label);
    const holder = element('span', 'worker-preview__action-icon');
    holder.setAttribute('aria-hidden', 'true');
    holder.innerHTML = glyph;
    button.append(holder);
    return button;
  }

  // O som ligado ou desligado vale para todos os vídeos, até a pessoa trocar.
  let muted = false;

  function soundButton(video) {
    const button = actionButton('Desligar o som', icons.soundOn);
    button.setAttribute('data-worker-sound', '');
    button.paint = () => {
      video.muted = muted;
      button.firstChild.innerHTML = muted ? icons.soundOff : icons.soundOn;
      button.setAttribute('aria-label', muted ? 'Ligar o som' : 'Desligar o som');
    };
    button.addEventListener('click', () => {
      muted = !muted;
      document.querySelectorAll('[data-worker-sound]').forEach(other => other.paint());
    });
    button.paint();
    return button;
  }

  function feedItem(post, authors, onComments) {
    const item = element('article', 'worker-preview__item');
    item.dataset.workerId = post.id;
    const reel = element('div', 'worker-preview__reel');
    const video = element('video', 'worker-preview__video');
    window.DokePublicationModal?.playRange(video, post);
    video.loop = video.playsInline = true;
    video.preload = 'none';
    video.poster = post.photo || '';
    video.addEventListener('loadedmetadata', () => video.toggleAttribute('data-portrait', video.videoHeight > video.videoWidth));
    const [format, x, y] = String(post.video_frame || 'original').split('/');
    video.style.objectFit = Number(format) ? 'cover' : 'contain';
    if (Number(format)) video.style.objectPosition = x + '% ' + y + '%';

    const play = element('button', 'worker-preview__play');
    play.type = 'button';
    const glyph = element('span');
    play.append(glyph);
    const paint = () => {
      play.classList.toggle('is-playing', !video.paused);
      glyph.textContent = video.paused ? '▶' : '❚❚';
      play.setAttribute('aria-label', video.paused ? 'Reproduzir vídeo' : 'Pausar vídeo');
    };
    const toggle = () => { if (video.paused) video.play().catch(() => {}); else video.pause(); };
    play.addEventListener('click', toggle);
    video.addEventListener('click', toggle);
    video.addEventListener('play', paint);
    video.addEventListener('pause', paint);
    paint();

    const caption = element('div', 'worker-preview__caption');
    const creator = element('div', 'worker-preview__creator');
    const copy = element('div', 'worker-preview__creator-copy');
    const line = element('div', 'worker-preview__name-line');
    const profile = element('a', '', 'Ver perfil');
    profile.href = 'perfil.html?id=' + encodeURIComponent(post.professional_id);
    line.append(element('strong', '', nameOf(authors, post)), profile);
    copy.append(line, window.DokePublicationModal.fillWithTags(element('span'), post.description, 'workers'));
    const avatar = window.DokeCommentPanel.avatar(authors.get(post.professional_id) || { name: 'Profissional' });
    avatar.classList.add('worker-preview__avatar');
    creator.append(avatar, copy);
    const actions = element('div', 'doke-publication-modal__actions');
    caption.append(creator, actions);
    reel.append(video, element('div', 'worker-preview__shade'), play, caption, window.DokePublicationModal.holdVideo(video));

    const side = element('aside', 'worker-preview__actions');
    side.setAttribute('aria-label', 'Ações do vídeo');
    const comments = actionButton('Abrir comentários', icons.comment);
    comments.addEventListener('click', onComments);
    const send = actionButton('Compartilhar', icons.share);
    send.addEventListener('click', () => window.DokePublicationModal.share(post, send));
    const like = element('div', 'worker-preview__like');
    window.DokePublicationModal.holdLike(like, 'worker-preview__action-icon');
    side.append(like, comments, send, soundButton(video));
    item.append(reel, side);

    // Curtir, orçamento e denúncia são os mesmos da publicação; só chegam quando o vídeo aparece.
    let loaded = false;
    item.activate = () => {
      if (!video.getAttribute('src')) video.src = post.video;
      video.play().catch(() => {});
      if (loaded) return;
      loaded = true;
      window.DokePublicationModal.mountActions(actions, post, like);
      window.DokePublicationModal.likeOnDoubleTap(reel, item);
    };
    item.deactivate = () => video.pause();
    return item;
  }

  // O visualizador é um só para todas as páginas, montado na primeira abertura.
  function viewer() {
    let root = document.querySelector('[data-worker-preview]');
    if (root) return root;
    root = element('section', 'worker-preview worker-preview--centered doke-overlay doke-overlay--media');
    root.setAttribute('data-worker-preview', '');
    root.setAttribute('aria-hidden', 'true');
    root.hidden = true;
    root.innerHTML = '<div class="worker-preview__scrim doke-overlay__backdrop"></div>'
      + '<button class="worker-preview__close worker-preview__close--fixed doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" data-worker-preview-close aria-label="Fechar workers">'
      + icon('<path d="M6 6l12 12M18 6 6 18"></path>') + '</button>'
      + '<div class="worker-preview__stage doke-overlay__surface doke-modal-surface doke-modal-surface--media" role="dialog" aria-modal="true" aria-label="Vídeos de profissionais">'
      + '<aside class="worker-preview__comments" id="worker-preview-comments-panel" data-worker-preview-comments aria-label="Comentários do worker"></aside>'
      + '<div class="worker-preview__feed" data-worker-preview-feed aria-label="Feed vertical de workers"></div>'
      + '</div>';
    document.body.append(root);
    return root;
  }

  function open(posts, id, trigger, authors = new Map()) {
    const start = posts.findIndex(post => post.id === id);
    if (start < 0) return;
    const root = viewer();
    closeViewer();
    const feed = root.querySelector('[data-worker-preview-feed]');
    const panel = root.querySelector('[data-worker-preview-comments]');
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const sideComments = window.matchMedia('(min-width: 1330px), (min-width: 1181px) and (max-height: 640px)');
    let active = -1;
    let overlay = null;

    const commentsVisible = () => root.classList.contains('comments-visible');
    function syncComments(visible = commentsVisible()) {
      root.classList.toggle('comments-visible', visible);
      panel.inert = !visible;
      panel.setAttribute('aria-hidden', String(!visible));
      feed.inert = visible && !sideComments.matches;
    }
    function mountComments() {
      const post = posts[active];
      const repository = window.DokePublicationCommentsRepository;
      const source = {
        ownerId: post.professional_id, viewerId: '',
        load: async () => {
          source.viewerId = await repository.viewerId().catch(() => '');
          return repository.list(post.id);
        },
        add: (text, parentId) => repository.add(post.id, text, parentId),
        like: (id, liked) => repository.likeComment(id, liked),
        remove: comment => repository.remove(comment)
      };
      window.DokeCommentPanel.mount(panel, source, { onClose: () => syncComments(false) });
    }
    const items = posts.map((post, index) => feedItem(post, authors, () => {
      const show = !(commentsVisible() && active === index);
      activate(index);
      if (show) mountComments();
      syncComments(show);
    }));

    function activate(index) {
      const next = Math.max(0, Math.min(items.length - 1, index));
      if (next === active) return;
      items[active]?.deactivate();
      active = next;
      items.forEach((item, position) => item.classList.toggle('is-active', position === active));
      items[active].activate();
      if (commentsVisible()) mountComments();
    }
    function scrollTo(index) {
      activate(index);
      feed.scrollTo({ top: feed.scrollTop + items[active].getBoundingClientRect().top - feed.getBoundingClientRect().top });
    }

    const scrollY = window.scrollY;
    const observer = new IntersectionObserver(entries => {
      const seen = entries.filter(entry => entry.isIntersecting && entry.intersectionRatio >= 0.6)[0];
      if (seen) activate(items.indexOf(seen.target));
    }, { root: feed, threshold: [0.6] });

    function close() {
      closeViewer = () => {};
      controller.abort();
      observer.disconnect();
      overlay?.close({ restoreFocus: false });
      items.forEach(item => item.deactivate());
      feed.replaceChildren();
      syncComments(false);
      root.hidden = true;
      root.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('worker-preview-open');
      document.body.style.top = '';
      window.scrollTo({ top: scrollY, behavior: 'instant' });
      trigger?.focus({ preventScroll: true });
    }
    closeViewer = close;

    feed.replaceChildren(...items);
    document.body.style.top = '-' + scrollY + 'px';
    document.body.classList.add('worker-preview-open');
    root.hidden = false;
    root.setAttribute('aria-hidden', 'false');
    syncComments(false);
    scrollTo(start);
    items.forEach(item => observer.observe(item));

    const closer = root.querySelector('[data-worker-preview-close]');
    closer.addEventListener('click', close, options);
    root.querySelector('.worker-preview__scrim')?.addEventListener('click', close, options);
    sideComments.addEventListener('change', () => syncComments(), options);
    document.addEventListener('keydown', event => {
      if (event.target.closest?.('input, textarea, select, dialog, [contenteditable]')) return;
      if (event.key === 'Escape' && !overlay) close();
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        scrollTo(active + (event.key === 'ArrowDown' ? 1 : -1));
      }
    }, options);
    overlay = window.Doke?.overlayExperience?.open({
      id: 'workers-preview', kind: 'lightbox', root, surface: root,
      trigger, initialFocus: closer, lockScroll: false, returnFocus: false,
      onRequestClose: ({ reason }) => {
        if (reason === 'escape' && commentsVisible()) syncComments(false);
        else close();
      }
    }) || null;
    closer.focus({ preventScroll: true });
  }

  // Preenche as fileiras de vídeos da página; sem nenhum vídeo, a seção não aparece.
  async function render() {
    const publications = window.KontratPublications;
    if (!publications) return;
    for (const list of document.querySelectorAll('[data-list-kind="workers"]')) {
      if (list.dataset.workerPosts) continue;
      list.dataset.workerPosts = 'loading';
      const section = list.closest('section');
      list.replaceChildren(...Array.from({ length: 4 }, skeleton));
      section.removeAttribute('data-home-posts-empty');
      try {
        const posts = await publications.load(12, undefined, { video: true });
        const authors = await people(posts);
        if (!list.isConnected) continue;
        list.replaceChildren(...posts.map(post => card(post, posts, authors)));
        section.toggleAttribute('data-home-posts-empty', !posts.length);
        list.dataset.workerPosts = 'ready';
      } catch {
        // Sem resposta do servidor a seção some; a próxima visita tenta de novo.
        list.replaceChildren();
        section.setAttribute('data-home-posts-empty', '');
        delete list.dataset.workerPosts;
      }
    }
  }

  function create({ signal } = {}) {
    render();
    const close = () => closeViewer();
    signal?.addEventListener('abort', close, { once: true });
    return close;
  }

  document.addEventListener('doke:route-ready', render);
  document.addEventListener('DOMContentLoaded', render);

  return Object.freeze({ create, card, people, open, skeleton });
})();
