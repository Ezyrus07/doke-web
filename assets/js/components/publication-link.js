(function (root) {
  'use strict';
  const path = '/inicio.html';

  function url(id) {
    const target = new URL(path, root.location.origin);
    target.searchParams.set('publicacao', id);
    return target.href;
  }

  function identify(value) {
    const text = String(value || '').trim();
    if (!text || /\s/.test(text)) return '';
    try {
      const parsed = new URL(text, root.location.origin);
      const id = parsed.searchParams.get('publicacao');
      if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password ||
          parsed.pathname !== path || parsed.hash || [...parsed.searchParams].length !== 1 ||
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
    const entry = load(id);
    if (entry.data !== undefined) fill(card, entry.data);
    else entry.task.then((data) => fill(card, data)).catch(() => {});
  }

  root.DokePublicationLink = Object.freeze({ url, identify, render });
})(window);
