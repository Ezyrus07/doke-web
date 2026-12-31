(function (root) {
  'use strict';
  const path = '/inicio.html';

  function url(id) {
    const target = new URL(path, root.location.origin);
    target.searchParams.set('publicacao', id);
    return target.href;
  }

  // Fora do site vai o endereço com prévia (foto e texto). No computador ele não existe.
  function publicUrl(value) {
    const id = identify(value);
    const local = /^(localhost$|\[|\d+(\.\d+){3}$)/.test(root.location.hostname);
    return id && !local ? new URL('/p/' + id, root.location.origin).href : value;
  }

  function identify(value) {
    const text = String(value || '').trim();
    if (!text || /\s/.test(text)) return '';
    try {
      const parsed = new URL(text, root.location.origin);
      const shared = /^\/p\/([\w-]+)$/.exec(parsed.pathname);
      const id = shared ? shared[1] : parsed.searchParams.get('publicacao');
      if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password ||
          (!shared && parsed.pathname !== path) || parsed.hash || [...parsed.searchParams].length !== (shared ? 0 : 1) ||
          !/^[\w-]{1,128}$/.test(id || '')) return '';
      return id;
    } catch {
      return '';
    }
  }

  // Os endereços assinados das fotos valem uma hora; o cartão é buscado de novo antes disso.
  const cache = new Map();
  function load(id) {
    const known = cache.get(id);
    if (known && Date.now() - known.at < 1800000) return known;
    const entry = { at: Date.now() };
    entry.task = (async () => {
      const [post] = await root.DokeProfessionalPortfolioRepository.listRecent(1, id);
      if (!post) return (entry.data = null);
      const { data } = await root.DokeSupabase.getClient().from('user_profiles')
        .select('username, avatar_url').eq('user_id', post.professional_id);
      return (entry.data = { post, author: data?.[0] });
    })();
    // Falha de rede não fica guardada: a próxima vez tenta de novo.
    entry.task.catch(() => cache.delete(id));
    cache.set(id, entry);
    return entry;
  }

  // A janela da publicação só é baixada onde aparece um cartão.
  const viewerStyles = [
    'assets/css/components/portfolio-post.css?v=20261230-perfil-2',
    'assets/css/components/publication-modal.css?v=20261230-junto-1',
    'assets/css/components/publication-share.css?v=20261230-chats-1'
  ];
  // Vídeo abre como worker, em tela cheia; estes estilos só entram quando há um vídeo.
  const workerStyles = [
    'assets/css/components/before-after-workers-preview.css?v=20261230-teclado-1',
    'assets/css/pages/home-overlays/workers-feed-base.css?v=20261230-letra-1',
    'assets/css/pages/home-overlays/workers-feed-card-layout.css?v=20260427-v21',
    'assets/css/components/overlays/overlay-contract.css?v=20261230-letra-1'
  ];
  const viewerScripts = [
    'assets/js/components/load-failed.js?v=20261230-tentar-1',
    'assets/js/repositories/publication-comments-repository.js?v=20261230-respostas-2',
    'assets/js/components/comment-panel.js?v=20261230-respostas-2',
    'assets/js/components/publication-share.js?v=20261230-previa-1',
    'assets/js/pages/profile/professional-portfolio.js?v=20261230-antigas-1',
    'assets/js/components/publication-modal.js?v=20261230-junto-1',
    'assets/js/pages/home/workers.js?v=20261230-junto-1'
  ];
  const attach = (selector, make, always) => {
    const path = make.src || make.href;
    if (!always && document.querySelector(selector + '[' + (make.src ? 'src' : 'href') + '*="' + new URL(path).pathname.slice(1) + '"]')) return null;
    return new Promise((resolve, reject) => {
      make.addEventListener('load', resolve, { once: true });
      make.addEventListener('error', () => { make.remove(); reject(new Error('viewer-unavailable')); }, { once: true });
      document.head.append(make);
    });
  };
  // Conferido a cada abertura: a navegação interna desliga ou tira os estilos que não são da página.
  const style = (href) => {
    const file = href.split('?')[0];
    const same = [...document.querySelectorAll('link[rel="stylesheet"]')].filter((link) => (link.getAttribute('href') || '').includes(file));
    const own = same.find((link) => link.ready);
    if (same.some((link) => link !== own && link.media !== 'not all')) return null;
    if (own) {
      own.media = 'all';
      own.removeAttribute('data-doke-route-style-inactive');
      return own.ready;
    }
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href });
    link.ready = attach('link', link, true);
    return link.ready;
  };
  const loadStyles = (list) => Promise.all(list.map(style));
  let viewer;
  function loadViewer() {
    viewer ||= (async () => {
      await loadStyles(viewerStyles);
      // Em ordem: a janela usa o que os anteriores definem.
      for (const src of viewerScripts) await attach('script', Object.assign(document.createElement('script'), { src, async: false }));
      if (!root.DokePublicationModal || !root.DokeHomeWorkers) throw new Error('viewer-unavailable');
    })();
    viewer.catch(() => { viewer = null; });
    return viewer;
  }

  // Toca no cartão e a publicação abre por cima da conversa; o ✕ devolve à conversa.
  function show({ post, author }, card) {
    const open = () => {
      if (!post.video) return root.DokePublicationModal.open(post, { ownerId: post.professional_id, trigger: card });
      const authors = new Map([[post.professional_id, {
        name: author?.username ? '@' + author.username : 'Profissional', avatar: author?.avatar_url || ''
      }]]);
      return root.DokeHomeWorkers.open([post], post.id, card, authors);
    };
    loadStyles(post.video ? viewerStyles.concat(workerStyles) : viewerStyles).then(open)
      .catch(() => root.location.assign(card.href));
  }
  function openHere(event, card, id) {
    // Abrir em outra aba continua sendo um link comum.
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const known = cache.get(id)?.data;
    if (known === null) return event.preventDefault();
    event.preventDefault();
    event.stopPropagation();
    if (known && root.DokePublicationModal && root.DokeHomeWorkers) return show(known, card);
    Promise.all([load(id).task, loadViewer()])
      .then(([data]) => { if (data && card.isConnected) show(data, card); })
      .catch((error) => { console.error('dbg ' + error.message + ' ' + !!root.DokePublicationModal + !!root.DokeHomeWorkers + !!root.DokeProfessionalPortfolio + !!root.DokeCommentPanel); root.location.assign(card.href); });
  }

  const element = (tag, name, text) => {
    const node = document.createElement(tag);
    node.className = 'doke-shared-post' + name;
    if (text) node.textContent = text;
    return node;
  };

  function fill(card, data) {
    const [author, media, caption] = card.children;
    if (!data) {
      caption.textContent = 'Essa publicação não está mais disponível.';
      media.remove();
      author.remove();
      return;
    }
    const { post } = data;
    const name = data.author?.username ? '@' + data.author.username : 'Publicação';
    author.replaceChildren();
    if (data.author?.avatar_url) {
      const face = element('img', '__face');
      face.src = data.author.avatar_url;
      face.alt = '';
      author.append(face);
    }
    author.append(element('span', '__name', name));
    const visual = document.createElement(post.video ? 'video' : 'img');
    if (post.video) {
      // Só o primeiro quadro: quem toca abre a publicação.
      visual.muted = true;
      visual.playsInline = true;
      visual.preload = 'metadata';
      visual.src = post.video + '#t=0.1';
      media.classList.add('doke-shared-post__media--video');
    } else {
      visual.src = post.photo || '';
      visual.alt = '';
    }
    media.replaceChildren(visual);
    caption.textContent = post.description || '';
  }

  function render(container, value = container.textContent) {
    const id = identify(value);
    if (!id) return;
    // O cartão já nasce no tamanho final, para a conversa não pular quando a foto chega.
    const card = element('a', '');
    card.href = url(id);
    card.setAttribute('aria-label', 'Abrir publicação');
    card.append(element('span', '__author', 'Publicação'), element('span', '__media'), element('span', '__caption', 'Abrir publicação'));
    container.replaceChildren(card);
    loadViewer().catch(() => {});
    const entry = load(id);
    if (entry.data !== undefined) fill(card, entry.data);
    else entry.task.then((data) => fill(card, data)).catch(() => {});
    entry.task.then((data) => data?.post.video && loadStyles(workerStyles)).catch(() => {});
  }

  // Na janela e antes de todos: assim a navegação interna não leva a pessoa para fora da conversa.
  root.addEventListener?.('click', (event) => {
    const card = event.target.closest?.('a.doke-shared-post');
    if (card) openHere(event, card, identify(card.href));
  }, true);

  root.DokePublicationLink = Object.freeze({ url, publicUrl, identify, render });
})(window);
