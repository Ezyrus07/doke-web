(function (root) {
  'use strict';

  async function render() {
    const list = document.getElementById('home-publications-track');
    const portfolio = root.DokeProfessionalPortfolio;
    const repository = root.DokeProfessionalPortfolioRepository;
    if (!list || !portfolio || !repository || list.dataset.homePosts) return;
    list.dataset.homePosts = 'loading';
    const section = list.closest('.home-publications');
    section.removeAttribute('data-home-posts-empty');
    list.replaceChildren(...Array.from({ length: 4 }, portfolio.renderSkeleton));
    try {
      const posts = await load(8, undefined, { video: false });
      if (!list.isConnected) return;
      list.replaceChildren(...posts.map(card));
      section.toggleAttribute('data-home-posts-empty', !posts.length);
      list.dataset.homePosts = 'ready';
    } catch {
      if (!list.isConnected) return;
      // Sem resposta do servidor a seção some; a próxima visita tenta de novo.
      list.replaceChildren();
      section.setAttribute('data-home-posts-empty', '');
      delete list.dataset.homePosts;
    }
  }

  async function load(limit, id, filter) {
    await clientReady();
    const posts = await root.DokeProfessionalPortfolioRepository.listRecent(limit, id, filter);
    const authors = await authorsOf(posts);
    return posts.map(post => Object.assign(post, { author: authors.get(post.professional_id) }));
  }

  // @ e foto de quem publicou; sem eles o card continua aparecendo.
  async function authorsOf(posts) {
    const client = root.DokeSupabase?.getClient();
    const ids = Array.from(new Set(posts.map(post => post.professional_id)));
    if (!client || !ids.length) return new Map();
    const { data } = await client.from('user_profiles').select('user_id, username, avatar_url').in('user_id', ids);
    return new Map((data || []).map(row => [row.user_id, row]));
  }

  // O aviso de comentário traz para cá com a publicação já aberta.
  let openedLink = '';
  async function openLinked() {
    const id = new URLSearchParams(root.location.search).get('publicacao');
    if (!id || openedLink === id || !document.getElementById('home-publications-track')) return;
    openedLink = id;
    try {
      const [post] = await load(1, id);
      if (post) root.DokePublicationModal?.open(post, { ownerId: post.professional_id });
      else root.DokeDialog?.alert('Essa publicação não está mais disponível.', { title: 'Publicação' });
    } catch {
      openedLink = '';
    }
  }

  // O SDK chega depois da página; vindo de outra página pela navegação interna, ninguém o pediu ainda.
  function clientReady() {
    if (root.supabase) return undefined;
    let sdk = document.querySelector('script[src*="@supabase/supabase-js"]');
    if (!sdk) {
      sdk = document.createElement('script');
      sdk.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
      document.head.append(sdk);
    }
    return new Promise(resolve => {
      sdk.addEventListener('load', resolve, { once: true });
      sdk.addEventListener('error', resolve, { once: true });
    });
  }

  function card(post) {
    const node = root.DokeProfessionalPortfolio.renderPost(post, { menu: false });
    const meta = document.createElement('div');
    meta.className = 'profile-portfolio-post__meta';
    const link = document.createElement('a');
    link.className = 'profile-portfolio-post__profile';
    link.href = 'perfil.html?id=' + encodeURIComponent(post.professional_id);
    const name = post.author?.username ? '@' + post.author.username : 'Ver perfil';
    if (post.author) link.append(root.DokeCommentPanel.avatar({ name, avatar: post.author.avatar_url }));
    // Usuário e data em duas linhas ao lado da foto: lado a lado, os dois quebravam no celular.
    const copy = document.createElement('span');
    copy.className = 'profile-portfolio-post__author';
    const handle = document.createElement('span');
    handle.className = 'profile-portfolio-post__handle';
    handle.textContent = name;
    copy.append(handle);
    const date = node.querySelector('time');
    if (date) copy.append(date);
    link.append(copy);
    meta.append(link);
    node.querySelector('.profile-portfolio-post__info').append(meta);
    return node;
  }

  // A página de resultados usa a mesma leitura e o mesmo card.
  root.KontratPublications = Object.freeze({ load, card });
  document.addEventListener('doke:route-ready', render);
  document.addEventListener('doke:route-ready', openLinked);
  openLinked();
  render();
})(window);
