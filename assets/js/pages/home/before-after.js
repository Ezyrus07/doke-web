window.DokeHomeBeforeAfter = (() => {
  const DEMO_VIDEO = 'assets/media/workers/worker-demo.mp4';

  const CASES = [
    {
      id: 'case-kitchen',
      mediaType: 'photo',
      mediaImage: 'https://images.pexels.com/photos/6489127/pexels-photo-6489127.jpeg?auto=compress&cs=tinysrgb&w=1400',
      title: 'Cozinha com marcenaria sob medida',
      provider: 'Studio Casa Viva',
      avatar: 'SC',
      rating: '4,9',
      meta: 'Marcenaria e reforma • Salvador, BA',
      description: 'Projeto com marcenaria sob medida, iluminação linear e bancada contínua para melhorar circulação e leitura visual do ambiente.',
      likes: '4,2k',
      commentsCount: '128',
      saves: '860',
      highlights: [
        'Marcenaria planejada para aumentar armazenamento sem sobrecarregar o volume visual.',
        'Bancada contínua para simplificar o uso e melhorar a sensação de amplitude.',
        'Iluminação de apoio integrada para destacar acabamento e funcionalidade.'
      ],
      comments: [
        { avatar: 'LT', name: 'Lucas Torres', time: '6 min', text: 'Essa bancada contínua deixou a cozinha muito mais elegante.', likes: '4 curtidas' },
        { avatar: 'SC', name: 'Studio Casa Viva', time: 'agora', text: 'Foi pensada para unir preparação, apoio e limpeza em uma só leitura.', likes: '5 curtidas' }
      ]
    },
    {
      id: 'case-reforma',
      mediaType: 'video',
      mediaPoster: 'https://images.pexels.com/photos/1571460/pexels-photo-1571460.jpeg?auto=compress&cs=tinysrgb&w=1400',
      mediaVideo: DEMO_VIDEO,
      title: 'Tour rápido da reforma',
      provider: 'Renato Acabamentos',
      avatar: 'RA',
      rating: '4,9',
      meta: 'Reformas e acabamentos • Salvador, BA',
      description: 'Tour em vídeo mostrando acabamentos, integração da sala e leitura mais clara do espaço depois da reforma.',
      likes: '4,9k',
      commentsCount: '184',
      saves: '1,3k',
      highlights: [
        'Vídeo curto para apresentar o resultado real da reforma com mais contexto.',
        'Acabamentos claros e escada em destaque para valorizar profundidade e circulação.',
        'Formato ideal para gerar prova visual rápida sem deixar o card pesado.'
      ],
      comments: [
        { avatar: 'LT', name: 'Lucas Torres', time: '4 min', text: 'O vídeo ajuda muito mais do que só uma foto.', likes: '3 curtidas' },
        { avatar: 'AM', name: 'Amanda Rocha', time: '16 min', text: 'Queria ver uma solução parecida para sala integrada.', likes: '6 curtidas' },
        { avatar: 'RA', name: 'Renato Acabamentos', time: 'agora', text: 'Posso mostrar um antes e depois parecido também.', likes: '9 curtidas' }
      ]
    },
    {
      id: 'case-living-room',
      mediaType: 'photo',
      mediaImage: 'https://images.pexels.com/photos/1571460/pexels-photo-1571460.jpeg?auto=compress&cs=tinysrgb&w=1400',
      title: 'Sala integrada com acabamento leve',
      provider: 'Studio Casa Viva',
      avatar: 'SC',
      rating: '4,8',
      meta: 'Reforma e interiores • Salvador, BA',
      description: 'Sala integrada com acabamento claro, iluminação de apoio e circulação mais fluida para valorizar o uso diário.',
      likes: '3,1k',
      commentsCount: '86',
      saves: '640',
      highlights: [
        'Paleta leve para ampliar a percepção de espaço.',
        'Integração visual entre estar, jantar e circulação.',
        'Acabamento limpo para manter a reforma com leitura premium.'
      ],
      comments: [
        { avatar: 'LT', name: 'Lucas Torres', time: '9 min', text: 'A integração ficou bem mais limpa.', likes: '3 curtidas' },
        { avatar: 'SC', name: 'Studio Casa Viva', time: 'agora', text: 'A ideia foi reduzir ruído visual e destacar os materiais.', likes: '4 curtidas' }
      ]
    },
    {
      id: 'case-bathroom',
      mediaType: 'before-after',
      title: 'Banheiro revitalizado sem quebra-quebra',
      provider: 'Renato Acabamentos',
      avatar: 'RA',
      rating: '4,8',
      meta: 'Acabamentos e revitalização • Salvador, BA',
      visualClass: 'comparison-card__visual--bathroom',
      beforeImage: "https://images.pexels.com/photos/5598308/pexels-photo-5598308.jpeg?cs=srgb&dl=pexels-anntarazevich-5598308.jpg&fm=jpg&w=1200&fit=crop&auto=compress",
      afterImage: "https://images.pexels.com/photos/6969997/pexels-photo-6969997.jpeg?cs=srgb&dl=pexels-artbovich-6969997.jpg&fm=jpg&w=1200&fit=crop&auto=compress",
      description: 'Revitalização com foco em acabamento, iluminação e limpeza de obra. A comparação favorece a decisão do cliente sem transformar o modal em um painel pesado.',
      likes: '3,7k',
      commentsCount: '97',
      saves: '980',
      highlights: [
        'Novo revestimento sobre base existente para evitar quebra excessiva.',
        'Metais e bancada renovados para elevar a percepção de cuidado.',
        'Iluminação e paleta mais claras para ampliar a sensação de espaço.'
      ],
      comments: [
        { avatar: 'BR', name: 'Bruna Reis', time: '7 min', text: 'Esse tipo de reforma sem quebrar tudo é exatamente o que eu procurava.', likes: '4 curtidas' },
        { avatar: 'PH', name: 'Pedro Henrique', time: '19 min', text: 'O acabamento ficou muito mais limpo. Dá para fazer em banheiro alugado?', likes: '2 curtidas' },
        { avatar: 'RA', name: 'Renato Acabamentos', time: 'agora', text: 'Depende do material atual, mas dá para avaliar opções reversíveis.', likes: '8 curtidas' }
      ]
    }
  ];

  const CASES_BY_ID = Object.fromEntries(CASES.map((item) => [item.id, item]));

  const iconHeart = '<svg viewBox="0 0 24 24"><path d="M20.8 4.7a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21.2l7.8-7.7 1-1a5.5 5.5 0 0 0 0-7.8Z"></path></svg>';
  const iconComment = '<svg viewBox="0 0 24 24"><path d="M21 11.5a8.4 8.4 0 0 1-8.7 8.2 9.2 9.2 0 0 1-3.7-.8L3 20l1.4-4.8A8 8 0 0 1 3.6 12 8.4 8.4 0 0 1 12.3 3.8 8.4 8.4 0 0 1 21 11.5Z"></path></svg>';
  const iconSave = '<svg viewBox="0 0 24 24"><path d="M6.5 4.5h11A1.5 1.5 0 0 1 19 6v14l-7-4-7 4V6a1.5 1.5 0 0 1 1.5-1.5Z"></path></svg>';
  const iconShare = '<svg viewBox="0 0 24 24"><path d="M22 2 11 13"></path><path d="m22 2-7 20-4-9-9-4 20-7Z"></path></svg>';

  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));

  const parseCompactCount = (value) => {
    if (typeof value === 'number') return value;
    const normalized = String(value || '0').trim().toLowerCase().replace(/\s+/g, '');
    if (!normalized) return 0;
    if (normalized.endsWith('k')) {
      return Math.round(parseFloat(normalized.replace('k', '').replace(',', '.')) * 1000);
    }
    return parseInt(normalized.replace(/\D/g, ''), 10) || 0;
  };

  const formatCompactCount = (value) => {
    if (value >= 1000) return `${(value / 1000).toFixed(1).replace('.', ',')}k`;
    return `${value}`;
  };

  const formatCommentLikes = (value) => {
    const count = Number(value) || 0;
    if (count <= 0) return 'Curtir';
    return `${count} ${count === 1 ? 'curtida' : 'curtidas'}`;
  };

  const createId = (prefix = 'comment') => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  const normalizeComment = (comment, index = 0, parentPrefix = 'comment') => ({
    id: comment.id || `${parentPrefix}-${index}`,
    avatar: comment.avatar || 'DK',
    name: comment.name || 'Usuário',
    time: comment.time || 'agora',
    text: comment.text || '',
    likeCount: Number.isFinite(comment.likeCount) ? comment.likeCount : parseCompactCount(comment.likes),
    liked: Boolean(comment.liked),
    repliesOpen: Boolean(comment.repliesOpen),
    replies: Array.isArray(comment.replies)
      ? comment.replies.map((reply, replyIndex) => normalizeComment(reply, replyIndex, `${parentPrefix}-${index}-reply`))
      : []
  });

  const getStorageKey = (id) => `doke:before-after:${id}:state:v2`;

  const getDefaultState = (item) => ({
    liked: false,
    saved: false,
    following: false,
    likeCount: parseCompactCount(item.likes),
    saveCount: parseCompactCount(item.saves),
    commentTotal: parseCompactCount(item.commentsCount),
    comments: item.comments.map((comment, index) => normalizeComment(comment, index, `${item.id}-comment`))
  });

  const loadState = (item) => {
    const fallback = getDefaultState(item);
    try {
      const saved = JSON.parse(localStorage.getItem(getStorageKey(item.id)) || 'null');
      if (!saved || !Array.isArray(saved.comments)) return fallback;
      return {
        ...fallback,
        ...saved,
        comments: saved.comments.map((comment, index) => normalizeComment(comment, index, `${item.id}-comment`))
      };
    } catch (_) {
      return fallback;
    }
  };

  const saveState = (item, state) => {
    try {
      localStorage.setItem(getStorageKey(item.id), JSON.stringify(state));
    } catch (_) {
      // LocalStorage can be unavailable in private/restricted contexts. The UI still works in-memory.
    }
  };

  const ensureStylesheet = () => {
    const href = 'assets/css/components/before-after-workers-preview.css';
    if (document.querySelector('link[href*="before-after-workers-preview.css"]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `${href}?v=20260505-publication-modal-v2`;
    document.head.appendChild(link);
  };

  const createMediaMarkup = (item) => {
    if (item.mediaType === 'photo') {
      return `
        <div class="before-after-post__media-frame before-after-post__media-frame--single" data-before-after-media-frame data-before-after-view="single">
          <figure class="before-after-post__single-media before-after-post__single-media--photo" aria-label="Foto da publicação">
            <span class="before-after-post__single-badge">Foto</span>
            <img class="before-after-post__single-image" src="${item.mediaImage}" alt="${escapeHtml(item.title)}">
          </figure>
        </div>
      `;
    }

    if (item.mediaType === 'video') {
      return `
        <div class="before-after-post__media-frame before-after-post__media-frame--single" data-before-after-media-frame data-before-after-view="single">
          <figure class="before-after-post__single-media before-after-post__single-media--video" aria-label="Vídeo da publicação">
            <span class="before-after-post__single-badge">Vídeo</span>
            <video class="before-after-post__single-video" muted loop playsinline controls preload="metadata" poster="${item.mediaPoster}">
              <source src="${item.mediaVideo}" type="video/mp4">
            </video>
          </figure>
        </div>
      `;
    }

    return `
      <div class="before-after-post__media-frame" data-before-after-media-frame data-before-after-view="compare">
        <div class="before-after-post__comparison" data-before-after-comparison>
          <img class="before-after-post__comparison-image before-after-post__comparison-image--before" src="${escapeHtml(item.beforeImage)}" alt="Imagem de antes">
          <img class="before-after-post__comparison-image before-after-post__comparison-image--after" src="${escapeHtml(item.afterImage)}" alt="Imagem de depois">
          <span class="before-after-post__comparison-label before-after-post__comparison-label--before" aria-hidden="true">Antes</span>
          <span class="before-after-post__comparison-label before-after-post__comparison-label--after" aria-hidden="true">Depois</span>
          <span class="before-after-post__comparison-divider" aria-hidden="true"></span>
          <span class="before-after-post__comparison-handle" aria-hidden="true">↔</span>
          <input class="before-after-post__comparison-range" type="range" min="0" max="100" step="1" value="50" aria-label="Divisão entre antes e depois" aria-valuetext="Antes 50%, depois 50%" data-before-after-range>
        </div>

        <button class="before-after-post__media-nav before-after-post__media-nav--before" type="button" data-before-after-media-mode="before" aria-label="Ver somente a imagem de antes">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"></path></svg>
        </button>
        <button class="before-after-post__media-nav before-after-post__media-nav--after" type="button" data-before-after-media-mode="after" aria-label="Ver somente a imagem de depois">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"></path></svg>
        </button>

        <div class="before-after-post__media-switch" role="group" aria-label="Alternar visualização do antes e depois">
          <button type="button" data-before-after-media-mode="before">Antes</button>
          <button class="is-active" type="button" data-before-after-media-mode="compare">Comparar</button>
          <button type="button" data-before-after-media-mode="after">Depois</button>
        </div>
      </div>
    `;
  };

  const buildStructure = (root) => {
    const dialog = root.querySelector('.before-after-preview__dialog');
    if (!dialog || dialog.dataset.instagramLayout === 'v5-comments') return;

    dialog.dataset.instagramLayout = 'v5-comments';
    dialog.innerHTML = `
      <button class="before-after-preview__close before-after-preview__close--fixed doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" data-before-after-close aria-label="Fechar antes e depois">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>
      </button>

      <article class="before-after-post" role="dialog" aria-modal="true" aria-label="Publicação antes e depois">
        <section class="before-after-post__viewer" aria-label="Mídia do antes e depois">
          <div class="before-after-post__media" data-before-after-preview-media></div>
        </section>

        <aside class="before-after-post__sidebar" aria-label="Comentários do antes e depois">
          <header class="before-after-post__header">
            <a class="before-after-post__author" data-before-after-preview-profile aria-disabled="true" tabindex="-1" title="Perfil indisponível">
              <span class="before-after-post__avatar" data-before-after-preview-avatar>DK</span>
              <span class="before-after-post__author-copy">
                <strong data-before-after-preview-provider>—</strong>
                <small><span class="before-after-post__rating">★ <b data-before-after-preview-rating>—</b></span><span data-before-after-preview-meta>—</span></small>
              </span>
            </a>
            <button class="before-after-post__follow" type="button" data-before-after-follow>Seguir</button>
            <button class="before-after-post__more" type="button" aria-label="Mais opções">
              <span aria-hidden="true"></span><span aria-hidden="true"></span><span aria-hidden="true"></span>
            </button>
          </header>

          <section class="before-after-post__comments-sheet" data-before-after-comments-sheet>
          <div class="before-after-post__comments-head">
            <strong><span data-before-after-comment-count>0</span> comentários</strong>
            <button class="before-after-post__comments-close doke-close-button doke-icon-btn doke-icon-btn--flat" type="button" data-before-after-comments-close aria-label="Fechar comentários">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>
            </button>
          </div>

          <div class="before-after-post__comments-scroll" data-before-after-comments>
            <article class="before-after-post__caption">
              <span class="before-after-post__avatar before-after-post__avatar--sm" data-before-after-preview-avatar>DK</span>
              <div class="before-after-post__caption-copy">
                <p><strong data-before-after-preview-provider>—</strong> <b data-before-after-preview-title>—</b> <span data-before-after-preview-description>—</span></p>
                <div class="before-after-post__changes">
                  <span>O que mudou</span>
                  <ul data-before-after-preview-highlights></ul>
                </div>
                <time>há 18 horas</time>
              </div>
            </article>

            <div class="before-after-post__comments-list" data-before-after-comments-list></div>
          </div>

        </section>

          <footer class="before-after-post__footer">
            <div class="before-after-post__actions" aria-label="Ações do antes e depois">
              <div class="before-after-post__actions-left">
                <button class="before-after-post__action before-after-post__action--like" type="button" data-before-after-like-button aria-label="Curtir caso">
                  <span aria-hidden="true">${iconHeart}</span>
                </button>
                <button class="before-after-post__action before-after-post__action--comment" type="button" data-before-after-comments-focus aria-label="Comentar">
                  <span aria-hidden="true">${iconComment}</span>
                </button>
                <button class="before-after-post__action before-after-post__action--share" type="button" data-before-after-share aria-label="Compartilhar caso">
                  <span aria-hidden="true">${iconShare}</span>
                </button>
              </div>
              <button class="before-after-post__action before-after-post__action--save" type="button" data-before-after-save-button aria-label="Salvar caso">
                <span aria-hidden="true">${iconSave}</span>
              </button>
            </div>

            <div class="before-after-post__engagement">
              <strong><span data-before-after-like-count>0</span> curtidas</strong>
              <button type="button" data-before-after-comments-focus>Ver todos os <span data-before-after-comment-count>0</span> comentários</button>
            </div>

            <div class="before-after-post__timestamp">
              <span>há 18 horas</span>
              <a data-before-after-preview-service aria-disabled="true" tabindex="-1">Serviço indisponível</a>
            </div>

            <form class="doke-chat-composer doke-chat-composer--comment" data-before-after-comment-form autocomplete="off">
<span class="before-after-post__replying" data-before-after-replying hidden>
                  Respondendo a <b></b>
                  <button type="button" data-before-after-cancel-reply aria-label="Cancelar resposta">cancelar</button>
                </span>
<div class="doke-comment-composer__picker" data-publication-emoji-picker role="group" aria-label="Emojis" hidden><button type="button" class="doke-icon-btn doke-icon-btn--flat" data-publication-emoji-value="😀" aria-label="Inserir 😀">😀</button><button type="button" class="doke-icon-btn doke-icon-btn--flat" data-publication-emoji-value="👏" aria-label="Inserir 👏">👏</button><button type="button" class="doke-icon-btn doke-icon-btn--flat" data-publication-emoji-value="❤️" aria-label="Inserir ❤️">❤️</button><button type="button" class="doke-icon-btn doke-icon-btn--flat" data-publication-emoji-value="👍" aria-label="Inserir 👍">👍</button><button type="button" class="doke-icon-btn doke-icon-btn--flat" data-publication-emoji-value="🔥" aria-label="Inserir 🔥">🔥</button><button type="button" class="doke-icon-btn doke-icon-btn--flat" data-publication-emoji-value="✨" aria-label="Inserir ✨">✨</button><button type="button" class="doke-icon-btn doke-icon-btn--flat" data-publication-emoji-value="🙌" aria-label="Inserir 🙌">🙌</button><button type="button" class="doke-icon-btn doke-icon-btn--flat" data-publication-emoji-value="😊" aria-label="Inserir 😊">😊</button></div>
<div class="doke-chat-composer__field"><textarea class="doke-chat-composer__input doke-textarea" rows="1" data-before-after-comment-input placeholder="Adicione um comentário..." aria-label="Adicionar comentário" maxlength="220"></textarea><button class="doke-chat-composer__emoji doke-icon-btn doke-icon-btn--flat" type="button" data-publication-emoji aria-label="Inserir emoji" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"></circle><path d="M9 10h.01"></path><path d="M15 10h.01"></path><path d="M8.5 14.2c1 1.2 2.3 1.8 3.5 1.8s2.5-.6 3.5-1.8"></path></svg></button></div>
<button class="doke-chat-composer__send doke-icon-btn" type="submit" data-before-after-comment-submit aria-label="Publicar comentário" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12 20 4 14 20 11 13 4 12z"></path></svg></button></form>
          </footer>
        </aside>
      </article>
    `;
  };

  const hydratePublicationCards = ({ signal } = {}) => {
    const cards = [...document.querySelectorAll('.publication-card--video[data-before-after-trigger]')];
    const previewTimes = window.DokePublicationPreviewTimes || (window.DokePublicationPreviewTimes = new Map());
    const PREVIEW_HOVER_DELAY = 140;

    cards.forEach((card) => {
      const media = card.querySelector('.publication-card__media');
      const record = CASES_BY_ID[card.dataset.beforeAfterId || ''];
      if (!media || !record || record.mediaType !== 'video' || card.dataset.publicationPreviewHydrated === '1') return;
      card.dataset.publicationPreviewHydrated = '1';

      const poster = document.createElement('img');
      poster.className = 'publication-card__poster';
      poster.src = record.mediaPoster;
      poster.alt = '';
      poster.loading = 'lazy';
      poster.decoding = 'async';
      poster.setAttribute('aria-hidden', 'true');

      const video = document.createElement('video');
      video.className = 'publication-card__preview';
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.poster = record.mediaPoster;
      video.setAttribute('aria-hidden', 'true');

      media.prepend(video);
      media.prepend(poster);

      let hoverTimer = 0;

      const loadVideo = () => {
        if (!video.getAttribute('src')) {
          video.setAttribute('src', record.mediaVideo || DEMO_VIDEO);
          video.load();
        }
      };

      const start = () => {
        window.clearTimeout(hoverTimer);
        hoverTimer = window.setTimeout(() => {
          loadVideo();
          const savedTime = Number(previewTimes.get(record.id) || 0);
          if (savedTime > 0 && Math.abs(video.currentTime - savedTime) > 0.35) {
            try { video.currentTime = savedTime; } catch (_) {}
          }
          const playback = video.play();
          if (playback?.catch) playback.catch(() => {});
          card.classList.add('is-previewing');
        }, PREVIEW_HOVER_DELAY);
      };

      const stop = () => {
        window.clearTimeout(hoverTimer);
        if (!video.paused) previewTimes.set(record.id, video.currentTime);
        video.pause();
        card.classList.remove('is-previewing');
      };

      video.addEventListener('timeupdate', () => previewTimes.set(record.id, video.currentTime), { signal });
      card.addEventListener('mouseenter', start, { signal });
      card.addEventListener('pointerenter', start, { signal });
      card.addEventListener('focusin', start, { signal });
      card.addEventListener('mouseleave', stop, { signal });
      card.addEventListener('pointerleave', stop, { signal });
      card.addEventListener('focusout', stop, { signal });
    });
  };

  return {
    create({ signal } = {}) {
      ensureStylesheet();
      hydratePublicationCards({ signal });

      const triggers = [...document.querySelectorAll('[data-before-after-trigger]')];
      const root = document.querySelector('[data-before-after-preview]');
      if (!root) return () => {};

      buildStructure(root);

      const mediaHost = root.querySelector('[data-before-after-preview-media]');
      const titles = [...root.querySelectorAll('[data-before-after-preview-title]')];
      const avatars = [...root.querySelectorAll('[data-before-after-preview-avatar]')];
      const providers = [...root.querySelectorAll('[data-before-after-preview-provider]')];
      const metas = [...root.querySelectorAll('[data-before-after-preview-meta]')];
      const rating = root.querySelector('[data-before-after-preview-rating]');
      const description = root.querySelector('[data-before-after-preview-description]');
      const highlights = root.querySelector('[data-before-after-preview-highlights]');
      const likeButton = root.querySelector('[data-before-after-like-button]');
      const likeCountNodes = [...root.querySelectorAll('[data-before-after-like-count]')];
      const saveButton = root.querySelector('[data-before-after-save-button]');
      const commentCountNodes = [...root.querySelectorAll('[data-before-after-comment-count]')];
      const commentsRegion = root.querySelector('[data-before-after-comments]');
      const commentsList = root.querySelector('[data-before-after-comments-list]');
      const commentsSheet = root.querySelector('[data-before-after-comments-sheet]');
      const commentsFocusButtons = [...root.querySelectorAll('[data-before-after-comments-focus]')];
      const commentsCloseButtons = [...root.querySelectorAll('[data-before-after-comments-close]')];
      const closeButtons = [...root.querySelectorAll('[data-before-after-close]')];
      const followButton = root.querySelector('[data-before-after-follow]');
      const shareButton = root.querySelector('[data-before-after-share]');
      const commentForm = root.querySelector('[data-before-after-comment-form]');
      const commentFormParent = commentForm?.parentNode;
      const commentFormNextSibling = commentForm?.nextSibling;
      const commentInput = root.querySelector('[data-before-after-comment-input]');
      const commentSubmit = root.querySelector('[data-before-after-comment-submit]');
      const replyingHint = root.querySelector('[data-before-after-replying]');
      const cancelReply = root.querySelector('[data-before-after-cancel-reply]');

      let currentMediaView = 'compare';
      let currentItem = null;
      let currentState = null;
      let replyTargetId = null;
      let lockedScrollY = 0;
      let lockedAnchor = null;
      let viewportLocked = false;
      let lastTrigger = null;
      let lastCommentsTrigger = null;

      const commentsMedia = window.matchMedia('(max-width: 760px)');
      const isMobileCommentsSheet = () => commentsMedia.matches;

      const setCommentsVisible = (visible, { focusInput = false, restoreFocus = false } = {}) => {
        const shouldShow = Boolean(visible && isMobileCommentsSheet());
        if (commentForm && commentsSheet && commentFormParent) {
          if (shouldShow && commentForm.parentNode !== commentsSheet) {
            commentsSheet.appendChild(commentForm);
          } else if (!shouldShow && commentForm.parentNode !== commentFormParent) {
            const next = commentFormNextSibling?.parentNode === commentFormParent ? commentFormNextSibling : null;
            commentFormParent.insertBefore(commentForm, next);
          }
        }
        root.classList.toggle('comments-visible', shouldShow);
        commentsCloseButtons.forEach((button) => {
          button.setAttribute('aria-expanded', String(shouldShow));
          button.setAttribute('aria-label', shouldShow ? 'Ocultar comentários' : 'Mostrar comentários');
        });
        if (!shouldShow && commentsRegion) commentsRegion.scrollTop = 0;
        if (!shouldShow && restoreFocus && !root.hidden && !signal?.aborted && lastCommentsTrigger?.isConnected) {
          lastCommentsTrigger.focus({ preventScroll: true });
        }
        if (shouldShow && focusInput && commentsSheet?.querySelector('[data-before-after-comment-form]:not([hidden])')) {
          window.requestAnimationFrame(() => commentInput?.focus({ preventScroll: true }));
        }
      };

      const syncCommentsLayout = () => {
        const formHadFocus = commentForm?.contains(document.activeElement);
        setCommentsVisible(false);
        if (formHadFocus && !root.hidden && !signal?.aborted) {
          commentInput?.focus({ preventScroll: true });
        }
      };
      commentsMedia.addEventListener('change', syncCommentsLayout, { signal });

      const lockViewport = (anchor = null) => {
        viewportLocked = true;
        lockedScrollY = window.scrollY || window.pageYOffset || 0;
        lockedAnchor = anchor ? {
          node: anchor,
          top: anchor.getBoundingClientRect().top
        } : null;
        document.body.style.top = `-${lockedScrollY}px`;
        document.body.classList.add('before-after-preview-open');
      };

      const unlockViewport = () => {
        if (!viewportLocked) return;
        viewportLocked = false;
        const top = document.body.style.top;
        document.body.classList.remove('before-after-preview-open');
        document.body.style.top = '';
        const nextScrollY = top ? Math.abs(parseInt(top, 10)) || lockedScrollY : lockedScrollY;
        const restore = () => window.scrollTo({ top: nextScrollY, behavior: 'auto' });
        const restoreAnchor = () => {
          if (!lockedAnchor?.node?.isConnected) return;
          const currentTop = lockedAnchor.node.getBoundingClientRect().top;
          window.scrollTo({ top: Math.max(0, window.scrollY + currentTop - lockedAnchor.top), behavior: 'auto' });
        };
        restore();
        window.requestAnimationFrame(restore);
        window.setTimeout(restore, 50);
        window.setTimeout(() => {
          restore();
          restoreAnchor();
        }, 180);
        window.setTimeout(() => {
          restoreAnchor();
          lockedAnchor = null;
        }, 420);
      };

      const syncFormState = () => {
        if (!commentInput || !commentSubmit) return;
        commentSubmit.disabled = commentInput.value.trim().length === 0;
      };

      const clearReplyTarget = () => {
        replyTargetId = null;
        if (replyingHint) {
          replyingHint.hidden = true;
          const nameNode = replyingHint.querySelector('b');
          if (nameNode) nameNode.textContent = '';
        }
        if (commentInput) commentInput.placeholder = 'Adicione um comentário...';
      };

      const findComment = (comments, id) => comments.find((comment) => comment.id === id);

      const getReplyTarget = () => currentState ? findComment(currentState.comments, replyTargetId) : null;

      const focusCommentInput = () => {
        if (isMobileCommentsSheet()) setCommentsVisible(true);
        commentsRegion?.scrollTo({ top: commentsRegion.scrollHeight, behavior: 'smooth' });
        window.requestAnimationFrame(() => commentInput?.focus({ preventScroll: true }));
      };

      const setReplyTarget = (commentId) => {
        const target = currentState ? findComment(currentState.comments, commentId) : null;
        if (!target) return;
        replyTargetId = commentId;
        if (replyingHint) {
          replyingHint.hidden = false;
          const nameNode = replyingHint.querySelector('b');
          if (nameNode) nameNode.textContent = target.name;
        }
        if (commentInput) commentInput.placeholder = `Responder a ${target.name}...`;
        focusCommentInput();
      };

      const syncStateUI = () => {
        if (!currentState || !currentItem) return;

        likeButton?.classList.toggle('is-active', currentState.liked);
        likeButton?.setAttribute('aria-label', currentState.liked ? 'Descurtir caso' : 'Curtir caso');
        saveButton?.classList.toggle('is-active', currentState.saved);
        saveButton?.setAttribute('aria-label', currentState.saved ? 'Remover dos salvos' : 'Salvar caso');

        if (followButton) {
          followButton.classList.toggle('is-active', currentState.following);
          followButton.textContent = currentState.following ? 'Seguindo' : 'Seguir';
          followButton.setAttribute('aria-label', currentState.following ? `Deixar de seguir ${currentItem.provider}` : `Seguir ${currentItem.provider}`);
        }

        likeCountNodes.forEach((node) => { node.textContent = formatCompactCount(currentState.likeCount); });
        commentCountNodes.forEach((node) => { node.textContent = formatCompactCount(currentState.commentTotal); });
      };

      const createCommentMarkup = (comment, { isReply = false } = {}) => {
        const repliesCount = comment.replies?.length || 0;
        const ariaName = escapeHtml(comment.name);
        return `
          <article class="before-after-post__comment${isReply ? ' before-after-post__comment--reply' : ''}" data-comment-id="${escapeHtml(comment.id)}">
            <span class="before-after-post__avatar before-after-post__avatar--sm">${escapeHtml(comment.avatar)}</span>
            <div class="before-after-post__comment-body">
              <div class="before-after-post__comment-head">
                <strong>${escapeHtml(comment.name)}</strong>
                <span>${escapeHtml(comment.time)}</span>
              </div>
              <p>${escapeHtml(comment.text)}</p>
              <div class="before-after-post__comment-meta">
                <button class="before-after-post__comment-like-text${comment.liked ? ' is-active' : ''}" type="button" data-before-after-comment-like aria-label="Curtir comentário de ${ariaName}">${formatCommentLikes(comment.likeCount)}</button>
                ${!isReply ? `<button type="button" data-before-after-reply="${escapeHtml(comment.id)}">Responder</button>` : ''}
                ${!isReply && repliesCount ? `<button type="button" data-before-after-toggle-replies="${escapeHtml(comment.id)}" aria-expanded="${comment.repliesOpen ? 'true' : 'false'}">${comment.repliesOpen ? 'Ocultar respostas' : `Ver respostas (${repliesCount})`}</button>` : ''}
              </div>
              ${!isReply && repliesCount ? `
                <div class="before-after-post__replies" data-before-after-replies="${escapeHtml(comment.id)}" ${comment.repliesOpen ? '' : 'hidden'}>
                  ${comment.replies.map((reply) => createCommentMarkup(reply, { isReply: true })).join('')}
                </div>
              ` : ''}
            </div>
            <button class="before-after-post__comment-like${comment.liked ? ' is-active' : ''}" type="button" data-before-after-comment-like aria-label="Curtir comentário de ${ariaName}">${iconHeart}</button>
          </article>
        `;
      };

      const renderComments = () => {
        if (!commentsList || !currentState) return;
        commentsList.innerHTML = currentState.comments.map((comment) => createCommentMarkup(comment)).join('');
      };

      const setMediaView = (view = 'compare') => {
        const safeView = ['before', 'compare', 'after', 'single'].includes(view) ? view : 'compare';
        currentMediaView = safeView;

        const frame = root.querySelector('[data-before-after-media-frame]');
        if (!frame) return;

        frame.dataset.beforeAfterView = safeView;
        frame.querySelectorAll('[data-before-after-media-mode]').forEach((button) => {
          const active = button.dataset.beforeAfterMediaMode === safeView;
          button.classList.toggle('is-active', active);
          button.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      };

      const render = (item) => {
        currentItem = item;
        currentState = loadState(item);
        replyTargetId = null;
        currentMediaView = 'compare';
        setCommentsVisible(false);

        if (mediaHost) {
          mediaHost.innerHTML = createMediaMarkup(item);
          setMediaView(item.mediaType === 'before-after' ? currentMediaView : 'single');
          const modalVideo = mediaHost.querySelector('.before-after-post__single-video');
          if (modalVideo) {
            const playback = modalVideo.play();
            if (playback?.catch) playback.catch(() => {});
          }
        }

        titles.forEach((title) => { title.textContent = item.title; });
        avatars.forEach((avatar) => { avatar.textContent = item.avatar; });
        providers.forEach((provider) => { provider.textContent = item.provider; });
        metas.forEach((meta) => { meta.textContent = item.meta; });
        if (rating) rating.textContent = item.rating;
        if (description) description.textContent = item.description;
        if (highlights) highlights.innerHTML = item.highlights.map((point) => `<li>${escapeHtml(point)}</li>`).join('');

        clearReplyTarget();
        if (commentInput) commentInput.value = '';
        syncFormState();
        renderComments();
        syncStateUI();
        triggers.forEach((trigger) => trigger.classList.toggle('is-active', trigger.dataset.beforeAfterId === item.id));
      };

      const persistAndRefresh = () => {
        if (!currentItem || !currentState) return;
        saveState(currentItem, currentState);
        renderComments();
        syncStateUI();
        syncFormState();
      };

      const open = (id, trigger) => {
        const item = CASES_BY_ID[id];
        if (!item) return;
        lastTrigger = trigger || lastTrigger;
        if (!document.body.classList.contains('before-after-preview-open')) lockViewport(lastTrigger);
        render(item);
        root.hidden = false;
        root.setAttribute('aria-hidden', 'false');
        setCommentsVisible(false);
        root.querySelector('.before-after-preview__close')?.focus({ preventScroll: true });
      };

      window.DokeOpenBeforeAfterPreview = open;

      const close = () => {
        if (root.hidden) return;
        root.querySelectorAll('video').forEach((video) => {
          try { video.pause(); } catch (_) {}
        });
        root.hidden = true;
        root.setAttribute('aria-hidden', 'true');
        setCommentsVisible(false);
        triggers.forEach((trigger) => trigger.classList.remove('is-active'));
        unlockViewport();
        lastTrigger?.focus({ preventScroll: true });
      };

      triggers.forEach((trigger) => {
        const handleOpen = (event) => {
          if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
          const control = event.target.closest('a, button, input, select, textarea, summary, label, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="link"], [aria-disabled="true"]');
          if (control && control !== trigger) return;
          open(trigger.dataset.beforeAfterId, trigger);
        };
        trigger.addEventListener('click', handleOpen, { signal });
        trigger.addEventListener('keydown', (event) => {
          if (event.defaultPrevented || event.target !== trigger || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (event.key === ' ' && event.repeat) return;
            trigger.click();
          }
        }, { signal });
      });


      mediaHost?.addEventListener('input', (event) => {
        const range = event.target.closest('[data-before-after-range]');
        if (!range) return;
        const comparison = range.closest('[data-before-after-comparison]');
        if (!comparison) return;
        const position = Math.max(0, Math.min(100, Number(range.value) || 0));
        // Runtime geometry only: one bounded custom property drives the reveal.
        comparison.style.setProperty('--ba-position', position + '%');
        range.setAttribute('aria-valuetext', 'Antes ' + position + '%, depois ' + (100 - position) + '%');
      }, { signal });

      mediaHost?.addEventListener('click', (event) => {
        const viewButton = event.target.closest('[data-before-after-media-mode]');
        if (!viewButton) return;
        event.preventDefault();
        event.stopPropagation();
        setMediaView(viewButton.dataset.beforeAfterMediaMode);
      }, { signal });

      likeButton?.addEventListener('click', () => {
        if (!currentState) return;
        currentState.liked = !currentState.liked;
        currentState.likeCount += currentState.liked ? 1 : -1;
        currentState.likeCount = Math.max(0, currentState.likeCount);
        persistAndRefresh();
      }, { signal });

      saveButton?.addEventListener('click', () => {
        if (!currentState) return;
        currentState.saved = !currentState.saved;
        persistAndRefresh();
      }, { signal });

      followButton?.addEventListener('click', () => {
        if (!currentState) return;
        currentState.following = !currentState.following;
        persistAndRefresh();
      }, { signal });

      shareButton?.addEventListener('click', () => {
        if (!shareButton) return;
        const originalLabel = shareButton.getAttribute('aria-label') || 'Compartilhar caso';
        shareButton.classList.add('is-sent');
        shareButton.setAttribute('aria-label', 'Compartilhado');
        window.setTimeout(() => {
          shareButton.classList.remove('is-sent');
          shareButton.setAttribute('aria-label', originalLabel);
        }, 1100);
      }, { signal });

      commentsFocusButtons.forEach((button) => button.addEventListener('click', () => {
        if (isMobileCommentsSheet()) {
          lastCommentsTrigger = button;
          setCommentsVisible(true);
          commentsRegion?.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
        focusCommentInput();
      }, { signal }));

      commentsCloseButtons.forEach((button) => button.addEventListener('click', () => {
        setCommentsVisible(false, { restoreFocus: true });
      }, { signal }));

      commentsList?.addEventListener('click', (event) => {
        if (!currentState) return;

        const commentNode = event.target.closest('[data-comment-id]');
        const commentId = commentNode?.dataset.commentId;
        if (!commentId) return;

        const parentComment = findComment(currentState.comments, commentId);
        const parentOfReply = currentState.comments.find((comment) => comment.replies?.some((reply) => reply.id === commentId));
        const targetComment = parentComment || parentOfReply?.replies.find((reply) => reply.id === commentId);
        if (!targetComment) return;

        const likeControl = event.target.closest('[data-before-after-comment-like]');
        if (likeControl) {
          targetComment.liked = !targetComment.liked;
          targetComment.likeCount += targetComment.liked ? 1 : -1;
          targetComment.likeCount = Math.max(0, targetComment.likeCount);
          persistAndRefresh();
          return;
        }

        const replyControl = event.target.closest('[data-before-after-reply]');
        if (replyControl) {
          setReplyTarget(replyControl.dataset.beforeAfterReply);
          return;
        }

        const repliesControl = event.target.closest('[data-before-after-toggle-replies]');
        if (repliesControl) {
          const comment = findComment(currentState.comments, repliesControl.dataset.beforeAfterToggleReplies);
          if (!comment) return;
          comment.repliesOpen = !comment.repliesOpen;
          persistAndRefresh();
        }
      }, { signal });

      commentInput?.addEventListener('input', syncFormState, { signal });
      const emojiButton = commentForm?.querySelector('[data-publication-emoji]');
      const emojiPicker = commentForm?.querySelector('[data-publication-emoji-picker]');
      const closeEmoji = () => { if (emojiPicker) emojiPicker.hidden = true; emojiButton?.setAttribute('aria-expanded','false'); };
      emojiButton?.addEventListener('click', () => {
        if (!emojiPicker) return;
        emojiPicker.hidden = !emojiPicker.hidden;
        emojiButton.setAttribute('aria-expanded', String(!emojiPicker.hidden));
      }, { signal });
      emojiPicker?.addEventListener('click', event => {
        const choice = event.target.closest('[data-publication-emoji-value]');
        if (!choice || !commentInput) return;
        const value = choice.dataset.publicationEmojiValue;
        if (commentInput.value.length - (commentInput.selectionEnd - commentInput.selectionStart) + value.length > commentInput.maxLength) return;
        commentInput.setRangeText(value, commentInput.selectionStart, commentInput.selectionEnd, 'end');
        closeEmoji(); syncFormState(); commentInput.focus({preventScroll:true});
      }, { signal });
      commentInput?.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          if (!commentSubmit?.disabled) commentForm?.requestSubmit();
        }
      }, { signal });
      commentForm?.addEventListener('submit', closeEmoji, { signal });
      closeButtons.forEach(button => button.addEventListener('click', closeEmoji, { signal }));
      commentsCloseButtons.forEach(button => button.addEventListener('click', closeEmoji, { signal }));


      cancelReply?.addEventListener('click', () => {
        clearReplyTarget();
        syncFormState();
        commentInput?.focus({ preventScroll: true });
      }, { signal });

      commentForm?.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!currentItem || !currentState || !commentInput) return;

        const text = commentInput.value.trim().replace(/\s+/g, ' ');
        if (!text) return;

        const newComment = normalizeComment({
          id: createId(replyTargetId ? 'reply' : 'comment'),
          avatar: 'DK',
          name: 'Você',
          time: 'agora',
          text,
          likeCount: 0,
          liked: false,
          replies: []
        });

        const target = getReplyTarget();
        if (target) {
          target.replies = target.replies || [];
          target.replies.push(newComment);
          target.repliesOpen = true;
        } else {
          currentState.comments.push(newComment);
        }

        currentState.commentTotal += 1;
        commentInput.value = '';
        clearReplyTarget();
        persistAndRefresh();
        focusCommentInput();
      }, { signal });

      closeButtons.forEach((button) => button.addEventListener('click', close, { signal }));
      root.querySelector('.before-after-preview__scrim')?.addEventListener('click', close, { signal });

      document.addEventListener('keydown', (event) => {
        if (root.hidden) return;
        if (event.key === 'Escape') {
          if (root.classList.contains('comments-visible')) {
            setCommentsVisible(false, { restoreFocus: true });
            return;
          }
          close();
        }
      }, { signal });

      const cleanupCommentsLayout = () => {
        commentsMedia.removeEventListener('change', syncCommentsLayout);
        root.hidden = true;
        root.setAttribute('aria-hidden', 'true');
        setCommentsVisible(false);
        document.body.classList.remove('before-after-preview-open');
        document.body.style.top = '';
      };
      document.addEventListener('doke:route-leaving', cleanupCommentsLayout, { once: true, signal });
      signal?.addEventListener('abort', cleanupCommentsLayout);

      return () => {
        document.removeEventListener('doke:route-leaving', cleanupCommentsLayout);
        commentsMedia.removeEventListener('change', syncCommentsLayout);
        close();
        setCommentsVisible(false);
      };
    }
  };
})();
