(function (root) {
  'use strict';

  const bindings = new WeakMap();
  let publishAbout;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function menuItem(label, action, danger) {
    const button = element('button', 'doke-dropdown__item' + (danger ? ' profile-portfolio-post__danger' : ''), label);
    button.type = 'button';
    button.dataset.portfolioAction = action;
    return button;
  }

  function renderMenu() {
    const menu = element('details', 'doke-dropdown profile-portfolio-post__menu');
    const trigger = element('summary', 'doke-dropdown__trigger', '⋯');
    trigger.setAttribute('aria-label', 'Opções da publicação');
    const items = element('div', 'doke-dropdown__menu');
    items.append(menuItem('Editar texto', 'edit'), menuItem('Apagar', 'delete', true));
    menu.append(trigger, items);
    return menu;
  }

  // Esqueleto no lugar da foto até ela chegar inteira, em vez de aparecer em faixas.
  function showWhenLoaded(image, url, className) {
    const placeholder = element('span', 'doke-skeleton-line ' + className);
    placeholder.setAttribute('aria-hidden', 'true');
    image.style.opacity = '0';
    const done = () => { image.style.opacity = ''; placeholder.remove(); };
    image.addEventListener('load', done);
    image.addEventListener('error', done);
    image.after(placeholder);
    image.src = url;
  }

  function renderPost(post, { menu = true } = {}) {
    const card = element('article', 'profile-portfolio-post');
    card.dataset.portfolioId = post.id;
    const cover = element('button', 'profile-portfolio-post__cover');
    cover.type = 'button';
    cover.setAttribute('aria-label', 'Abrir publicação: ' + post.description);
    cover.setAttribute('aria-haspopup', 'dialog');
    if (post.photo) {
      const image = element('img');
      image.alt = 'Foto do trabalho publicado';
      image.loading = 'lazy';
      cover.append(image);
      showWhenLoaded(image, post.photo, 'profile-portfolio-post__loading');
    }
    if (post.photos?.length > 1) {
      cover.append(element('span', 'profile-portfolio-post__badge',
        post.before_after ? 'Antes e depois' : post.photos.length + ' fotos'));
    }
    // Foto de um pedido concluído, autorizada pelo cliente.
    if (post.order_id) cover.append(element('span', 'profile-portfolio-post__badge', 'Serviço feito pela Kontrat'));
    cover.addEventListener('click', () => root.DokePublicationModal.open(post, { ownerId: post.professional_id, trigger: cover }));
    const info = element('div', 'profile-portfolio-post__info');
    info.append(element('p', 'profile-portfolio-post__text', post.description));
    card.append(cover, info);
    if (menu) card.append(renderMenu());
    return card;
  }

  // Na aba Workers o cartão é o mesmo da tela inicial; o dono só ganha o menu.
  function renderWorker(post, videos, authors) {
    const item = element('div', 'profile-portfolio-post profile-portfolio-post--video');
    item.dataset.portfolioId = post.id;
    item.append(root.DokeHomeWorkers.card(post, videos, authors), renderMenu());
    return item;
  }

  function renderSkeleton() {
    const card = element('article', 'profile-portfolio-post profile-portfolio-post--loading');
    card.setAttribute('aria-hidden', 'true');
    const info = element('div', 'profile-portfolio-post__info');
    info.append(element('span', 'doke-skeleton-line'));
    card.append(element('span', 'doke-skeleton-line profile-portfolio-post__cover'), info);
    return card;
  }

  // O número Trabalhos abre uma grade própria; a lista completa e a aba Workers ficam como estão.
  function mountJobs(section, ownerId, signal) {
    section.querySelectorAll('[data-jobs-view]').forEach(node => node.remove());
    section.removeAttribute('data-portfolio-view');
    const filters = element('div', 'profile-portfolio-filters');
    const grid = element('div', 'profile-portfolio-grid');
    const note = element('p');
    grid.dataset.jobsGrid = '';
    note.setAttribute('role', 'status');
    filters.dataset.jobsView = grid.dataset.jobsView = note.dataset.jobsView = '';
    filters.hidden = true;
    const chips = [['jobs', 'Feitos pela Kontrat'], ['all', 'Todas']].map(([view, label]) => {
      const chip = element('button', 'doke-filter-chip doke-chip doke-btn', label);
      chip.type = 'button';
      chip.addEventListener('click', () => select(view), { signal });
      filters.append(chip);
      return [view, chip];
    });
    section.querySelector('[data-portfolio-list]').before(filters, grid, note);
    let request = 0;

    async function select(view) {
      const current = ++request;
      filters.hidden = false;
      section.dataset.portfolioView = view;
      for (const [name, chip] of chips) {
        chip.setAttribute('aria-pressed', String(name === view));
        chip.classList.toggle('is-active', name === view);
      }
      if (view !== 'jobs') return;
      grid.replaceChildren(renderSkeleton(), renderSkeleton());
      note.textContent = '';
      try {
        const posts = await root.DokeProfessionalPortfolioRepository.list(ownerId, 0, 100, { jobs: true });
        if (current !== request) return;
        grid.replaceChildren(...posts.map(post => renderPost(post, { menu: false })));
        note.textContent = posts.length ? '' : 'Ainda não há fotos dos trabalhos.';
      } catch {
        if (current !== request) return;
        grid.replaceChildren();
        note.textContent = 'Não foi possível carregar agora. Tente novamente.';
      }
    }

    document.addEventListener('click', event => {
      if (!event.target.closest('[data-open-jobs]')) return;
      document.querySelector('a.profile-tabs__item[href="#profile-posts"]')?.click();
      select('jobs');
    }, { signal });
    section.dataset.jobsReady = '';
  }

  function setProfile(ownerId, { canPublish = false } = {}) {
    const section = document.getElementById('profile-posts');
    const list = section?.querySelector('[data-portfolio-list]');
    if (!list || !ownerId) return;
    const prior = bindings.get(section);
    if (prior?.ownerId === ownerId) {
      prior.setPermission(canPublish);
      return;
    }
    prior?.dispose();
    const repository = root.DokeProfessionalPortfolioRepository;
    const status = section.querySelector('[data-portfolio-status]');
    const empty = section.querySelector('[data-profile-empty-state]');
    const retry = section.querySelector('[data-portfolio-retry]');
    const opener = section.querySelector('[data-portfolio-open]');
    const dialog = document.querySelector('[data-portfolio-dialog]');
    const workers = document.getElementById('profile-workers');
    const workerList = workers?.querySelector('[data-worker-list]');
    const workerOpener = workers?.querySelector('[data-worker-open]');
    const controller = new AbortController();
    const options = { signal: controller.signal };
    let version = 0;
    let current = [];

    async function manage(action, post) {
      const dialogs = root.DokeDialog;
      if (action === 'edit') {
        const text = await dialogs.prompt('', post.description, {
          title: 'Editar texto', label: 'Descrição do trabalho', maxLength: 500, required: true, confirmText: 'Salvar'
        });
        const description = String(text || '').trim();
        if (!description || description === post.description) return;
        await repository.update(ownerId, post.id, description);
      } else {
        const confirmed = await dialogs.confirm('A foto sai do seu perfil e não dá para desfazer.', {
          title: 'Apagar publicação?', confirmText: 'Apagar', danger: true
        });
        if (!confirmed) return;
        await repository.remove(ownerId, post.id);
      }
      await refresh();
      if (!status.textContent) status.textContent = action === 'edit' ? 'Texto atualizado.' : 'Publicação apagada.';
    }

    function setPermission(allowed) {
      canPublish = allowed;
      if (opener) opener.disabled = !allowed;
      if (workerOpener) workerOpener.disabled = !allowed;
      workers?.toggleAttribute('data-portfolio-owner', allowed);
      section.toggleAttribute('data-portfolio-owner', allowed);
    }

    async function refresh() {
      const request = ++version;
      // Depois de editar ou apagar, volta com o mesmo tanto que já estava na tela.
      const size = Math.max(24, current.length);
      retry.hidden = true;
      empty.hidden = true;
      status.textContent = '';
      list.setAttribute('aria-busy', 'true');
      if (!list.querySelector('[data-portfolio-id]')) list.replaceChildren(renderSkeleton(), renderSkeleton(), renderSkeleton());
      try {
        const posts = await repository.list(ownerId, 0, size);
        if (request !== version || !section.isConnected) return;
        hasMore = posts.length === size;
        await show(posts, request);
      } catch {
        if (request !== version || !section.isConnected) return;
        list.removeAttribute('aria-busy');
        list.querySelectorAll('.profile-portfolio-post--loading').forEach(card => card.remove());
        status.textContent = 'Não foi possível carregar as publicações.';
        retry.hidden = false;
      }
    }

    // As mais antigas chegam quando a pessoa chega ao fim da lista; o botão também serve.
    async function loadMore() {
      if (loadingMore || !hasMore) return;
      loadingMore = true;
      const request = version;
      for (const button of more) button.disabled = true;
      try {
        const posts = await repository.list(ownerId, current.length);
        if (request !== version || !section.isConnected) return;
        hasMore = posts.length === 24;
        const known = new Set(current.map(post => post.id));
        const added = posts.filter(post => !known.has(post.id));
        await show(current.concat(added), request, added);
        // Se o fim continua à vista (poucas fotos entre muitos vídeos), olha de novo e segue.
        for (const button of more) { nearEnd.unobserve(button); nearEnd.observe(button); }
      } catch {
        if (request === version) status.textContent = 'Não foi possível carregar as publicações antigas.';
      } finally {
        loadingMore = false;
        for (const button of more) button.disabled = false;
      }
    }

    // Com `added`, só as novas entram na grade: o que já estava na tela não pisca.
    async function show(posts, request, added) {
        const photos = posts.filter(post => !post.video);
        if (added) list.append(...added.filter(post => !post.video).map(post => renderPost(post)));
        else list.replaceChildren(...photos.map(post => renderPost(post)));
        const videos = posts.filter(post => post.video);
        const authors = videos.length ? await root.DokeHomeWorkers.people(videos) : new Map();
        if (request !== version || !section.isConnected) return;
        renderWorkers(videos, authors);
        current = posts;
        empty.hidden = photos.length !== 0 || hasMore;
        list.removeAttribute('aria-busy');
        for (const button of more) button.hidden = !hasMore;
    }

    // Os vídeos ficam na aba Workers, com o mesmo menu de editar e apagar.
    function renderWorkers(videos, authors) {
      if (!workerList) return;
      workerList.replaceChildren(...videos.map(post => renderWorker(post, videos, authors)));
      const count = workers.querySelector('[data-worker-count]');
      if (count) count.textContent = videos.length === 1 && !hasMore ? '1 Worker publicado' : videos.length + (hasMore ? '+' : '') + ' Workers publicados';
      workers.querySelector('[data-profile-empty-state]').hidden = videos.length !== 0;
    }

    let hasMore = false;
    let loadingMore = false;
    // Um botão no fim das publicações e outro no fim dos workers.
    const more = [list, workerList].filter(Boolean).map(grid => {
      const button = grid.parentElement.querySelector(':scope > [data-portfolio-more]')
        || element('button', 'doke-btn doke-btn--tonal', 'Ver mais antigas');
      button.type = 'button';
      button.dataset.portfolioMore = '';
      button.hidden = true;
      grid.after(button);
      button.addEventListener('click', loadMore, options);
      return button;
    });
    const nearEnd = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) loadMore();
    }, { rootMargin: '200px' });
    more.forEach(button => nearEnd.observe(button));
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      refresh();
    });
    bindings.set(section, {
      ownerId, setPermission,
      dispose() {
        version++;
        controller.abort();
        observer.disconnect();
        nearEnd.disconnect();
      }
    });
    list.replaceChildren(renderSkeleton(), renderSkeleton(), renderSkeleton());
    empty.hidden = true;
    setPermission(canPublish);
    const onAction = event => {
      const button = event.target.closest('[data-portfolio-action]');
      if (!button || !canPublish) return;
      const card = button.closest('[data-portfolio-id]');
      const post = current.find(item => item.id === card.dataset.portfolioId);
      button.closest('details').open = false;
      if (post) manage(button.dataset.portfolioAction, post).catch(() => {
        status.textContent = 'Não foi possível salvar a mudança. Tente novamente.';
      });
    };
    list.addEventListener('click', onAction, options);
    workerList?.addEventListener('click', onAction, options);
    workerOpener?.addEventListener('click', () => opener.click(), options);
    document.addEventListener('click', event => {
      list.querySelectorAll('details[open]').forEach(menu => { if (!menu.contains(event.target)) menu.open = false; });
    }, options);
    observer.observe(section);
    if (workers) observer.observe(workers);
    mountJobs(section, ownerId, controller.signal);
    retry.addEventListener('click', refresh, options);
    if (!dialog || !opener) return;

    let product;
    const composer = root.DokePortfolioComposer.mount(dialog, opener, {
      signal: controller.signal,
      // Quem vende publica o próprio produto mesmo sem ser profissional verificado; o banco confere.
      canPublish: () => canPublish || Boolean(product),
      canTrim: () => repository.supportsTrim().catch(() => false),
      publish: async draft => {
        if (product) draft.productId = product.id;
        await repository.publish(ownerId, draft);
        await refresh();
        if (!status.textContent) status.textContent = 'Publicação adicionada ao seu perfil.';
      }
    });
    dialog.addEventListener('close', () => { product = undefined; }, options);
    publishAbout = (item) => { product = item; composer.open(item); };
  }

  root.DokeProfessionalPortfolio = Object.freeze({ setProfile, renderPost, renderSkeleton, showWhenLoaded,
    publishProduct: (item) => publishAbout?.(item) });
})(window);
