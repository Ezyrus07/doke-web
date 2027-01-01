/* Comunidades: lista, criar, entrar (aberta ou por código), sair e uma sala simples com membros e publicações.
   Tudo vem do servidor por Doke CommunityRepository; nada fica guardado no aparelho. */
window.DokeInitCommunity = function DokeInitCommunity() {
  const page = document.querySelector('[data-communities-page]');
  if (!page || page.dataset.communityReady === 'true') return;
  page.dataset.communityReady = 'true';

  const repository = window.DokeCommunityRepository;
  const lifecycle = window.Doke?.navigationLifecycle;
  const PAGE_SIZE = 24;
  const CATEGORY_LABELS = { condominios: 'Condomínios', reforma: 'Reformas', servicos: 'Serviços', tecnologia: 'Tecnologia', dicas: 'Dicas' };
  const ROLE_LABELS = { owner: 'Criador', moderator: 'Moderador', member: 'Membro' };

  const find = (selector) => page.querySelector(selector);
  const filters = [...page.querySelectorAll('[data-community-filter]')];
  const emptyState = find('[data-community-empty]');
  const grid = find('[data-community-grid]');
  const mineSection = find('[data-community-local-section]');
  const mineList = find('[data-community-continue-list]');
  const loadMoreWrap = find('[data-community-load-more-wrap]');
  const loadMoreButton = find('[data-community-load-more]');
  const discoverySearch = find('[data-community-discovery-search]');
  const discoverySearchInput = discoverySearch?.querySelector('input');
  const quickSearchInput = document.querySelector('#desktop-community-search');
  const searchInputs = [...new Set([...page.querySelectorAll('[data-community-search], [data-community-search-mobile]'), quickSearchInput].filter(Boolean))];
  const listingSections = [...page.querySelectorAll('[data-community-list-view], .communities-mobile-header')];
  const roomView = find('[data-community-room]');
  const phone = window.matchMedia('(max-width: 760px)');
  const detailsPanel = find('[data-community-room-details]');
  const detailsToggle = find('[data-community-room-details-toggle]');
  // Em tela larga a lista fica ao lado da sala; em tela pequena uma troca de lugar com a outra.
  const splitView = window.matchMedia('(min-width: 1024px)');
  // No celular, quem é membro entra pela capa com a lista de chats; o chat só abre ao tocar (ou por link direto).
  const phoneView = window.matchMedia('(max-width: 760px)');
  const linkedChannel = () => new URLSearchParams(window.location.search).get('canal');
  const setRoomHome = (home) => { page.dataset.communityHome = String(home); };
  const usesHome = () => phoneView.matches && state.room?.is_member === true;
  const codeFeedback = find('[data-community-code-feedback]');
  const codeModal = document.querySelector('[data-community-code-modal]');
  const createView = document.querySelector('[data-community-create-view]');
  const codeForm = codeModal?.querySelector('[data-community-code-modal-form]');
  const createForm = createView?.querySelector('[data-community-create-form]');
  const manageModal = document.querySelector('[data-community-manage-modal]');
  const editModal = document.querySelector('[data-community-edit-modal]');
  const editForm = editModal?.querySelector('[data-community-edit-form]');
  const reportModal = document.querySelector('[data-community-report-modal]');
  const reportForm = reportModal?.querySelector('[data-community-report-form]');
  const entryDialogs = [createView, codeModal, manageModal, editModal, reportModal].filter(Boolean);
  const retryButton = find('[data-community-retry]');
  const communitySkeleton = find('[data-community-hydration-skeleton]');
  const documentPreloader = document.documentElement.classList.contains('doke-community-document-reload')
    ? document.querySelector('[data-community-document-preloader]')
    : null;

  const state = { filter: 'all', search: '', offset: 0, discover: [], mine: [], hasMore: false, viewer: '', room: null, members: [], posts: [], channels: [], channelId: null, permissions: [], roles: [], memberRoles: new Map(), reports: [], banned: false, openComments: new Set(), token: 0 };
  const lifecycleController = new AbortController();
  const { signal } = lifecycleController;
  document.addEventListener('doke:route-leaving', () => lifecycleController.abort(), { once: true });

  const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  // Não há toast global nesta página: avisos aparecem na própria sala ou num aviso padrão do sistema.
  // Quem vem de um link sem acesso cai aqui: diz o motivo uma vez e limpa o endereço.
  const params = new URLSearchParams(window.location.search);
  if (params.get('communityAccess')) {
    const message = params.get('communityAccess') === 'missing'
      ? 'Essa comunidade não está mais disponível.'
      : 'Você não tem acesso a essa comunidade.';
    window.history.replaceState(window.history.state, '', window.location.pathname);
    window.DokeDialog?.alert(message, { title: 'Comunidades' });
  }

  const toast = (message) => {
    if (roomView && !roomView.hidden) { setRoomFeedback(message); return; }
    window.DokeDialog?.alert?.(message, { title: 'Comunidades' });
  };
  const isCurrent = () => page.isConnected && document.querySelector('[data-communities-page]') === page;

  /* ---------- estado da página (carregando, pronta, erro) ---------- */
  if (new URLSearchParams(window.location.search).has('c')) {
    const skeleton = find('[data-community-room-skeleton]');
    if (skeleton) skeleton.hidden = false;
  }

  const setCommunityPageState = (nextState) => {
    if (!isCurrent()) return;
    const loading = nextState === 'loading';
    if (communitySkeleton) {
      communitySkeleton.hidden = !loading;
      communitySkeleton.setAttribute('aria-hidden', 'true');
    }
    page.querySelectorAll('[data-community-hydration-content]').forEach((node) => {
      node.hidden = nextState !== 'hydrated' || (state.room && listingSections.includes(node));
      node.setAttribute('aria-hidden', String(node.hidden));
    });
    if (!loading && documentPreloader) {
      documentPreloader.hidden = true;
      documentPreloader.setAttribute('aria-hidden', 'true');
    }
    page.dataset.state = nextState;
    page.dataset.viewState = nextState === 'hydrated' ? 'ready' : nextState;
    page.setAttribute('aria-busy', String(loading));
    document.body.dataset.dataState = nextState;
    const stateRegion = find('[data-state-region]');
    const errorState = find('[data-state-error]');
    if (stateRegion) stateRegion.hidden = nextState !== 'error';
    if (errorState) errorState.hidden = nextState !== 'error';
    const hydrationState = nextState === 'hydrated' ? 'ready' : loading ? 'hydrating' : 'error';
    page.dataset.pageHydration = hydrationState;
    document.body.dataset.pageHydration = hydrationState;
    document.documentElement.dataset.pageHydration = hydrationState;
    const detail = { page: 'comunidade', state: hydrationState, source: 'community-listing' };
    if (hydrationState === 'ready') lifecycle?.page?.ready(detail);
    else if (hydrationState === 'error') lifecycle?.page?.fail(new Error('Community listing render failed.'), detail);
    else lifecycle?.page?.begin(detail);
    document.dispatchEvent(new CustomEvent('doke:page-hydration-state', { detail }));
  };

  /* ---------- lista ---------- */
  const memberLabel = (count) => `${count} ${Number(count) === 1 ? 'membro' : 'membros'}`;
  const visibilityLabel = (item) => (item.visibility === 'public' ? 'Aberta' : 'Só com código');
  const coverImage = (item) => (item.cover_url ? `<img alt="" loading="lazy" src="${escapeHtml(item.cover_url)}">` : '');

  const discoverCard = (item) => `
    <article class="community-find doke-card" data-community-discover-card data-community-card data-community-id="${escapeHtml(item.id)}">
      <div class="community-find__cover">${coverImage(item)}<span class="community-find__tag doke-chip">${escapeHtml(CATEGORY_LABELS[item.category] || 'Comunidade')}</span></div>
      <div class="community-find__body">
        <h2>${escapeHtml(item.name)}</h2>
        <p>${escapeHtml(item.description || 'Comunidade aberta para novos participantes.')}</p>
        <div class="community-find__footer">
          <span>${escapeHtml(memberLabel(item.member_count))}</span>
          <button class="doke-btn doke-btn--ghost doke-btn--sm" data-community-open type="button">Ver</button>
          <button class="doke-btn doke-btn--primary doke-btn--sm" data-community-public-join type="button">Participar</button>
        </div>
      </div>
    </article>`;

  const mineCard = (item) => `
    <article class="community-continue-card doke-card doke-community-card" data-community-card data-community-id="${escapeHtml(item.id)}" data-card-kind="community">
      ${coverImage(item)}
      <div class="community-continue-card__content">
        <h3>${escapeHtml(item.name)}</h3>
        <span class="community-activity">${item.my_role === 'owner' ? 'Sua' : escapeHtml(CATEGORY_LABELS[item.category] || 'Comunidade')} · ${escapeHtml(memberLabel(item.member_count))}</span>
      </div>
      <button class="community-open-button doke-btn" data-community-open type="button">Abrir</button>
    </article>`;

  const describeEmpty = () => {
    const untouched = !state.search && state.filter === 'all';
    const title = emptyState?.querySelector('.communities-empty-v2__copy strong');
    const text = emptyState?.querySelector('.communities-empty-v2__copy span');
    const retry = emptyState?.querySelector('[data-community-focus-search]');
    if (title) title.textContent = untouched ? 'Ainda não há outras comunidades.' : 'Não encontrou o que procurava?';
    if (text) {
      text.textContent = 'Tente ajustar os filtros ou buscar por outro termo.';
      text.hidden = untouched;
    }
    const code = emptyState?.querySelector('[data-community-code-trigger]');
    if (code) code.hidden = !untouched;
    // Sem nada para descobrir, a busca e as categorias não teriam o que mostrar.
    const nothing = untouched && state.discover.length === 0;
    page.querySelectorAll('[data-community-discovery-search], .communities-v2-filters:not(.communities-hydration-skeleton__filters), [data-community-mobile-search-toggle]').forEach((node) => { node.hidden = nothing; });
    if (retry) retry.hidden = untouched;
  };

  const renderListing = () => {
    if (mineSection) mineSection.hidden = state.mine.length === 0;
    if (mineList) mineList.innerHTML = state.mine.map(mineCard).join('');
    if (grid) grid.innerHTML = state.discover.map(discoverCard).join('');
    if (emptyState) {
      emptyState.hidden = state.discover.length > 0;
      describeEmpty();
    }
    if (loadMoreWrap) loadMoreWrap.hidden = !state.hasMore;
    if (loadMoreButton) loadMoreButton.hidden = !state.hasMore;
  };

  const fetchListing = async ({ append = false } = {}) => {
    const token = ++state.token;
    const offset = append ? state.offset + PAGE_SIZE : 0;
    const [discover, mine] = await Promise.all([
      repository.list({ search: state.search, category: state.filter === 'all' ? '' : state.filter, scope: 'others', limit: PAGE_SIZE, offset }),
      append ? null : repository.list({ scope: 'mine', limit: 50 })
    ]);
    if (token !== state.token || !isCurrent()) return false;
    state.offset = offset;
    state.discover = append ? state.discover.concat(discover) : discover;
    state.hasMore = discover.length === PAGE_SIZE;
    if (mine) state.mine = mine;
    renderListing();
    return true;
  };

  const loadListing = async () => {
    if (!isCurrent()) return;
    if (retryButton) retryButton.disabled = true;
    setCommunityPageState('loading');
    try {
      state.viewer = await repository.viewerId();
      // Endereço com ?c=: a sala abre primeiro e a lista carrega por trás, para o menu não aparecer antes da sala ao recarregar.
      await openRoomFromUrl();
      if (state.room) setCommunityPageState('hydrated');
      await fetchListing();
      page.dataset.communityHydrated = 'true';
      setCommunityPageState('hydrated');
    } catch (error) {
      console.warn('[DokeCommunity] Listing failed.', error);
      setCommunityPageState('error');
    } finally {
      if (retryButton) {
        retryButton.disabled = false;
        retryButton.hidden = page.dataset.state !== 'error';
      }
    }
  };

  const refreshListing = async () => {
    try { await fetchListing(); } catch (error) { console.warn('[DokeCommunity] Refresh failed.', error); }
  };

  /* ---------- busca e filtros ---------- */
  let searchTimer = 0;
  const applySearch = (input) => {
    if (!isCurrent() || !input) return;
    searchInputs.forEach((other) => { if (other !== input) other.value = input.value; });
    state.search = input.value.trim();
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(refreshListing, 250);
  };
  searchInputs.forEach((input) => {
    input.addEventListener('input', () => applySearch(input), { signal });
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !input.value) return;
      event.preventDefault();
      input.value = '';
      applySearch(input);
    }, { signal });
  });
  discoverySearch?.addEventListener('submit', (event) => { event.preventDefault(); applySearch(discoverySearchInput); }, { signal });
  quickSearchInput?.form?.addEventListener('submit', (event) => {
    if (!isCurrent()) return;
    event.preventDefault();
    applySearch(quickSearchInput);
  }, { signal });
  filters.forEach((filter) => {
    filter.addEventListener('click', () => {
      state.filter = filter.dataset.communityFilter || 'all';
      filters.forEach((item) => {
        const active = item === filter;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-pressed', String(active));
      });
      refreshListing();
    });
  });
  [loadMoreButton].filter(Boolean).forEach((button) => button.addEventListener('click', () => {
    button.disabled = true;
    fetchListing({ append: true })
      .catch(() => toast('Não foi possível carregar mais comunidades.'))
      .finally(() => { button.disabled = false; });
  }, { signal }));
  page.querySelectorAll('[data-community-focus-search]').forEach((trigger) => {
    trigger.addEventListener('click', () => {
      const target = discoverySearchInput || searchInputs[0];
      target?.focus();
      target?.select?.();
    });
  });
  find('[data-community-mobile-search-toggle]')?.addEventListener('click', () => discoverySearchInput?.focus(), { signal });

  /* ---------- diálogos de criar e de entrar por código ---------- */
  const modalTriggers = new Map();
  const setFeedback = (form, message, kind = 'success') => {
    const feedback = form?.querySelector('[data-community-action-feedback]');
    if (!feedback) return;
    feedback.textContent = message;
    feedback.dataset.state = kind;
    feedback.hidden = !message;
  };
  const setTriggersExpanded = (modal, expanded) => {
    if (!modal?.id) return;
    document.querySelectorAll(`[aria-controls="${modal.id}"]`).forEach((trigger) => trigger.setAttribute('aria-expanded', String(expanded)));
  };
  const openDialog = (modal, trigger = null) => {
    if (!modal || modal.open || entryDialogs.some((dialog) => dialog.open)) return;
    modalTriggers.set(modal, trigger);
    setFeedback(modal.querySelector('form'), '');
    modal.querySelector('form')?.reset();
    modal.querySelectorAll('[aria-invalid]').forEach((field) => field.removeAttribute('aria-invalid'));
    modal.showModal();
    document.body.classList.add('doke-system-dialog-open');
    setTriggersExpanded(modal, true);
    modal.querySelector('[autofocus]')?.focus();
  };
  entryDialogs.forEach((modal) => {
    const busy = () => modal.querySelector('form')?.hasAttribute('data-community-submitting');
    modal.addEventListener('cancel', (event) => { if (busy()) event.preventDefault(); });
    modal.querySelectorAll('[data-community-action-close]').forEach((button) => {
      button.addEventListener('click', () => { if (!busy()) modal.close(); });
    });
    let startedOnBackdrop = false;
    modal.addEventListener('pointerdown', (event) => { startedOnBackdrop = event.target === modal; });
    modal.addEventListener('click', (event) => {
      if (startedOnBackdrop && event.target === modal && !busy()) modal.close();
      startedOnBackdrop = false;
    });
    modal.addEventListener('close', () => {
      setTriggersExpanded(modal, false);
      const opener = modalTriggers.get(modal);
      modalTriggers.delete(modal);
      if (!entryDialogs.some((dialog) => dialog.open)) {
        if (!document.querySelector('.doke-system-dialog:not(dialog):not([hidden])')) document.body.classList.remove('doke-system-dialog-open');
        if (isCurrent() && opener?.isConnected) opener.focus({ preventScroll: true });
      }
    });
  });
  document.querySelectorAll('[data-community-code-trigger]').forEach((trigger) => trigger.addEventListener('click', () => openDialog(codeModal, trigger)));
  document.querySelectorAll('[data-community-create]').forEach((trigger) => trigger.addEventListener('click', () => openDialog(createView, trigger)));
  document.addEventListener('doke:mobile-shell-action', (event) => {
    if (!isCurrent()) return;
    if (event.detail?.action === 'community-code') openDialog(codeModal, event.detail.trigger);
    if (event.detail?.action === 'community-create') openDialog(createView, event.detail.trigger);
  }, { signal });
  const closeDialogs = () => entryDialogs.forEach((dialog) => { if (dialog.open) dialog.close(); });
  document.addEventListener('doke:route-leaving', closeDialogs, { signal });
  window.addEventListener('pagehide', closeDialogs, { signal });

  // Sem sessão não há o que criar nem em que entrar: o servidor também recusa, aqui só explicamos.
  const requireViewer = (form) => {
    if (state.viewer) return true;
    window.DokeDialog?.askLogin('Entre na sua conta para participar de comunidades.');
    return false;
  };

  const submitting = async (form, pendingMessage, operation) => {
    if (form.hasAttribute('data-community-submitting')) return;
    form.dataset.communitySubmitting = '';
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    setFeedback(form, pendingMessage, 'loading');
    try {
      await operation();
    } catch (error) {
      console.warn('[DokeCommunity]', error);
      setFeedback(form, friendlyError(error), 'error');
    } finally {
      delete form.dataset.communitySubmitting;
      submit.disabled = false;
    }
  };

  function friendlyError(error) {
    const text = `${error?.message || ''} ${error?.code || ''}`;
    if (/DOKE_COMMUNITY_ROLE_LIMIT/.test(text)) return 'Cada comunidade pode ter até 10 cargos.';
    if (/DOKE_COMMUNITY_ROLE_EXISTS/.test(text)) return 'Já existe um cargo com esse nome.';
    if (/DOKE_COMMUNITY_INVALID_ROLE_DATA/.test(text)) return 'O nome do cargo precisa ter de 2 a 24 letras.';
    if (/DOKE_COMMUNITY_INVALID_EVENT/.test(text)) return 'Informe um título de 3 a 80 letras e uma data que ainda vai acontecer.';
    if (/DOKE_COMMUNITY_EVENT_LIMIT/.test(text)) return 'A comunidade já tem 30 eventos marcados.';
    if (/DOKE_COMMUNITY_EVENT_GONE/.test(text)) return 'Esse evento não está mais disponível.';
    if (/DOKE_COMMUNITY_BLOCKED_LINK/.test(text)) return 'Esta comunidade não aceita links.';
    if (/DOKE_COMMUNITY_BLOCKED_WORD/.test(text)) return 'Seu texto tem uma palavra que esta comunidade não aceita.';
    if (/DOKE_COMMUNITY_INVALID_FILTER/.test(text)) return 'Cada palavra precisa ter de 2 a 40 letras, e a lista vai até 50.';
    if (/DOKE_COMMUNITY_INVALID_POLL/.test(text)) return 'A enquete precisa de 2 a 4 opções diferentes, com até 60 letras cada.';
    if (/DOKE_COMMUNITY_POLL_LOCKED/.test(text)) return 'Essa enquete já tem votos, então a pergunta não muda mais.';
    if (/DOKE_COMMUNITY_CHANNEL_LIMIT/.test(text)) return 'Cada comunidade pode ter até 10 canais.';
    if (/DOKE_COMMUNITY_CHANNEL_EXISTS/.test(text)) return 'Já existe um canal com esse nome.';
    if (/DOKE_COMMUNITY_CHANNEL_READ_ONLY/.test(text)) return 'Este canal é só leitura. Só quem cuida da comunidade publica nele.';
    if (/DOKE_COMMUNITY_INVALID_CHANNEL/.test(text)) return 'O nome do canal precisa ter de 2 a 30 letras.';
    if (/DOKE_COMMUNITY_CODE_INVALID|P0002/.test(text)) return 'Não encontramos uma comunidade com esse código.';
    if (/DOKE_COMMUNITY_LIMIT|54000/.test(text)) return 'Você já criou 5 comunidades. Esse é o limite por enquanto.';
    if (/DOKE_COMMUNITY_INVALID_NAME/.test(text)) return 'O nome precisa ter entre 3 e 60 caracteres.';
    if (/DOKE_COMMUNITY_INVALID_COVER|maximum allowed size|mime type|payload too large/i.test(text)) return 'Essa imagem não pode ser a capa. Use JPG, PNG ou WebP de até 5 MB.';
    if (/DOKE_COMMUNITY_ALREADY_REPORTED/.test(text)) return 'Você já denunciou essa publicação. Estamos analisando.';
    if (/DOKE_COMMUNITY_INVALID_COMMENT/.test(text)) return 'O comentário precisa ter entre 1 e 500 caracteres.';
    if (/DOKE_COMMUNITY_INVALID_REASON/.test(text)) return 'Conte o motivo em pelo menos 5 letras.';
    if (/DOKE_COMMUNITY_INVALID_RULES/.test(text)) return 'As regras precisam de título de 3 a 80 letras, texto de até 500 e no máximo 15 regras.';
    if (/DOKE_COMMUNITY_BANNED/.test(text)) return 'Você foi banido desta comunidade.';
    if (/DOKE_COMMUNITY_EDIT_NOT_ALLOWED/.test(text)) return 'Você não pode mais editar essa publicação.';
    if (/DOKE_COMMUNITY_INVALID_IMAGE/.test(text)) return 'Use uma imagem JPG, PNG ou WebP de até 5 MB.';
    if (/DOKE_COMMUNITY_COMMENT_GONE/.test(text)) return 'Esse comentário foi apagado. Atualize a conversa.';
    if (/DOKE_COMMUNITY_INVALID_TARGET|DOKE_COMMUNITY_INVALID_ROLE/.test(text)) return 'Essa ação não vale para essa pessoa.';
    if (/DOKE_AUTH_REQUIRED|DOKE_COMMUNITY_NOT_ALLOWED|42501|28000/.test(text)) return 'Entre na sua conta para fazer isso.';
    return 'Não foi possível concluir. Tente novamente.';
  }

  // Quem acaba de entrar recebe as boas-vindas e, se houver, lê as regras uma vez. Sem carregar, elas seguem no painel.
  async function welcomeOnEntry(communityId) {
    const [rows, message] = await Promise.all([repository.rules(communityId).catch(() => []), repository.welcome(communityId).catch(() => '')]);
    if (state.room?.id !== communityId) return;
    const name = state.room.name;
    await window.DokeDialog?.alert(message || 'Que bom ter você aqui.', { title: `Bem-vindo à comunidade ${name}`, confirmText: rows?.length ? 'Ver regras' : 'Entendi' });
    if (!rows?.length || state.room?.id !== communityId) return;
    const text = rows.map((rule, index) => `${index + 1}. ${rule.title}${rule.body ? `\n${rule.body}` : ''}`).join('\n\n');
    await window.DokeDialog?.alert(text, { title: `Regras de ${name}` });
  }

  // Quem abre um link de convite vê o código já preenchido e decide se entra. Guardado na aba para sobreviver ao login.
  const INVITE_KEY = 'kontrat:community-invite';
  function forgetInvite() { window.sessionStorage.removeItem(INVITE_KEY); }
  function openInvite() {
    const fromLink = window.location.hash.match(/^#convite=([A-Za-z0-9-]{4,32})$/);
    if (fromLink) {
      window.sessionStorage.setItem(INVITE_KEY, fromLink[1]);
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`);
    }
    const code = window.sessionStorage.getItem(INVITE_KEY);
    if (!code || !codeForm) return;
    openDialog(codeModal, null);
    codeForm.elements.communityCode.value = code;
  }
  // Fechar já logado é recusar o convite; sem login, ele espera a pessoa entrar.
  codeModal?.addEventListener('close', () => { if (state.viewer) forgetInvite(); });

  codeForm?.addEventListener('input', (event) => {
    event.target.removeAttribute('aria-invalid');
    setFeedback(codeForm, '');
  });
  codeForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!requireViewer(codeForm)) return;
    const field = codeForm.elements.communityCode;
    const code = field.value.trim();
    if (code.length < 4) {
      field.setAttribute('aria-invalid', 'true');
      setFeedback(codeForm, 'Digite o código de convite.', 'error');
      field.focus();
      return;
    }
    submitting(codeForm, 'Verificando o código…', async () => {
      try {
        const id = await repository.joinByCode(code);
        const alreadyMember = state.mine.some((item) => item.id === id);
        forgetInvite();
        codeModal.close();
        await refreshListing();
        await openRoom(id);
        if (!alreadyMember) welcomeOnEntry(id);
      } catch (error) {
        field.setAttribute('aria-invalid', 'true');
        throw error;
      }
    });
  });

  createForm?.addEventListener('input', (event) => {
    event.target.removeAttribute?.('aria-invalid');
    setFeedback(createForm, '');
  });
  createForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!requireViewer(createForm)) return;
    const nameField = createForm.elements.communityName;
    const name = nameField.value.trim();
    if (name.length < 3) {
      nameField.setAttribute('aria-invalid', 'true');
      setFeedback(createForm, 'O nome precisa ter pelo menos 3 caracteres.', 'error');
      nameField.focus();
      return;
    }
    if (state.mine.filter((item) => item.my_role === 'owner').length >= 5) {
      setFeedback(createForm, 'Você já criou 5 comunidades. Esse é o limite por enquanto.', 'error');
      return;
    }
    submitting(createForm, 'Criando comunidade…', async () => {
      const id = await repository.create({
        name,
        description: createForm.elements.communityDescription.value,
        visibility: createForm.elements.communityVisibility.value,
        category: createForm.elements.communityCategory.value
      });
      // A comunidade já existe: se só a categoria falhar, a sala abre e a pessoa tenta de novo em Editar.
      const service = createForm.elements.communityServiceCategory.value;
      const serviceFailed = service ? await repository.setServiceCategory(id, service).then(() => false, () => true) : false;
      const cover = createCover.change()?.file;
      const coverFailed = cover ? await repository.setCover(id, cover).then(() => false, () => true) : false;
      createView.close();
      await refreshListing();
      await openRoom(id);
      const missing = [serviceFailed && 'a categoria de serviço', coverFailed && 'a capa'].filter(Boolean).join(' e ');
      if (missing) setRoomFeedback(`A comunidade foi criada, mas não foi possível salvar ${missing}. Tente em Editar.`);
    });
  });

  /* ---------- sala ---------- */
  const roomNode = (selector) => roomView.querySelector(selector);
  const setRoomFeedback = (message) => {
    const node = roomNode('[data-community-room-feedback]');
    node.textContent = message || '';
    node.hidden = !message;
  };
  const formatDate = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
  };
  const initials = (name) => String(name || '?').trim().replace(/^@/, '').charAt(0).toUpperCase() || '?';
  // O @ identifica a pessoa; o nome completo só aparece quando ela não tem @.
  const personName = (row) => {
    const handle = row.username || row.author_username;
    return handle ? `@${handle}` : (row.display_name || row.author_name || 'Usuário');
  };

  // O nome usa a cor do cargo dado por último e abre o cartão de cargos da pessoa.
  const roleStyle = (color) => (/^#[0-9a-f]{6}$/i.test(color || '') ? ` style="--community-role-color: ${color}"` : '');
  const nameHtml = (userId, name) => `<button class="community-room__name" data-community-name="${escapeHtml(userId || '')}" type="button"${roleStyle(state.memberRoles.get(userId)?.at(-1)?.color)}>${escapeHtml(name)}</button>`;

  const setDetails = (open) => {
    if (!detailsPanel || !detailsToggle) return;
    detailsPanel.hidden = !open;
    detailsToggle.setAttribute('aria-expanded', String(open));
  };

  // No celular, entre tocar na comunidade e a sala chegar, o esqueleto já tem o formato da sala.
  const roomSkeleton = find('[data-community-room-skeleton]');
  const showRoomSkeleton = (visible, id) => {
    if (!roomSkeleton) return;
    // Membro no celular vai cair na entrada (capa e chats): o carregamento tem o mesmo formato.
    if (visible) {
      const mine = state.mine.find((item) => item.id === id);
      roomSkeleton.dataset.shape = phoneView.matches && !linkedChannel() && mine ? 'home' : 'chat';
      const cover = roomSkeleton.querySelector('.community-room-skeleton__cover');
      if (cover) cover.hidden = !mine?.cover_url;
    }
    roomSkeleton.hidden = !visible;
  };

  const showListing = () => {
    disconnectLive();
    showRoomSkeleton(false);
    state.room = null;
    setRoomHome(false);
    roomView.hidden = true;
    page.dataset.communityView = 'list';
    setDetails(false);
    setRoomPane('posts');
    page.querySelectorAll('[data-community-hydration-content]').forEach((node) => {
      node.hidden = page.dataset.state !== 'hydrated';
      node.setAttribute('aria-hidden', String(node.hidden));
    });
    document.title = 'Comunidades · Kontrat';
  };

  const live = { channel: null, roomId: '', online: 0, typing: '' };
  const paintLive = () => {
    const meta = roomNode('[data-community-room-meta]');
    const item = state.room;
    if (!item) return;
    meta.textContent = live.typing
      || (live.online ? [memberLabel(item.member_count), `${live.online} online`]
        : [CATEGORY_LABELS[item.category], visibilityLabel(item), memberLabel(item.member_count)]).filter(Boolean).join(' · ');
  };
  const disconnectLive = () => {
    live.channel?.disconnect().catch(() => {});
    Object.assign(live, { channel: null, roomId: '', online: 0, typing: '' });
  };
  const sendTyping = (active, kind) => { live.channel?.setTyping(active, kind).catch(() => {}); };
  const connectLive = (item) => {
    if (live.roomId === item.id && item.is_member) return;
    disconnectLive();
    const client = window.DokeSupabase?.getClient?.();
    if (!item.is_member || !state.viewer || !client || !window.DokeMessagesPresenceRepository) return;
    const channel = window.DokeMessagesPresenceRepository.create({
      client,
      config: { messagesPresenceEnabled: true, messagesPresenceChannelPrefix: 'doke:community:', messagesPresenceIdentify: true }
    });
    live.channel = channel;
    live.roomId = item.id;
    channel.connect({
      conversationId: item.id,
      sessionId: state.viewer,
      visibility: document.visibilityState,
      onPresence: ({ online }) => { if (live.channel !== channel) return; live.online = online; paintLive(); },
      onTyping: ({ active, kind, userId }) => {
        if (live.channel !== channel) return;
        // O nome vem da lista de membros do servidor, nunca do que o outro aparelho mandou.
        const username = state.members.find((member) => member.user_id === userId)?.username;
        live.typing = !active ? '' : `${username ? '@' + username : 'Alguém'} está ${kind === 'audio' ? 'gravando áudio' : 'digitando'}…`;
        paintLive();
      }
    // Sem a permissão no banco a sala segue normal, só sem estes avisos.
    }).catch(() => { if (live.channel === channel) disconnectLive(); });
  };
  document.addEventListener('visibilitychange', () => { live.channel?.trackVisibility(document.visibilityState); }, { signal });
  signal.addEventListener('abort', disconnectLive);

  const paintRoomHeader = (item, code) => {
    const mine = item.is_member;
    roomNode('[data-community-room-title]').textContent = item.name;
    roomNode('[data-community-room-meta]').textContent = [CATEGORY_LABELS[item.category], visibilityLabel(item), memberLabel(item.member_count)].filter(Boolean).join(' · ');
    roomNode('[data-community-room-avatar]').textContent = initials(item.name);
    find('[data-community-sidebar-name]').textContent = item.name;
    find('[data-community-sidebar-meta]').textContent = memberLabel(item.member_count);
    find('[data-community-sidebar-avatar]').textContent = initials(item.name);
    const sidebarCover = find('[data-community-sidebar-cover]');
    const sidebarCoverImage = find('[data-community-sidebar-cover-image]');
    sidebarCover.hidden = !item.cover_url;
    if (item.cover_url) sidebarCoverImage.src = item.cover_url; else sidebarCoverImage.removeAttribute('src');
    const about = roomNode('[data-community-room-description]');
    about.textContent = item.description || '';
    about.hidden = !item.description;
    roomNode('[data-community-room-join]').hidden = mine || state.banned;
    roomNode('[data-community-room-banned]').hidden = !state.banned;
    roomNode('[data-community-room-leave]').hidden = !mine || item.my_role === 'owner';
    const pinButton = roomNode('[data-community-room-preference="pinned"]');
    pinButton.hidden = !mine;
    pinButton.textContent = item.is_pinned ? 'Desafixar' : 'Fixar no topo';
    const muteButton = roomNode('[data-community-room-preference="muted"]');
    muteButton.hidden = !mine;
    muteButton.textContent = item.is_muted ? 'Reativar avisos' : 'Silenciar avisos';
    roomNode('[data-community-room-edit]').hidden = item.my_role !== 'owner';
    roomNode('[data-community-room-delete]').hidden = item.my_role !== 'owner';
    roomNode('[data-community-post-form]').hidden = !mine;
    // Só aparece quando o dono ligou a comunidade a uma categoria de anúncio.
    const serviceLink = roomNode('[data-community-service-link]');
    serviceLink.hidden = !item.service_category;
    if (item.service_category) {
      serviceLink.href = `resultados.html?category=${encodeURIComponent(item.service_category)}`;
      serviceLink.textContent = `Ver anúncios de ${item.service_category}`;
    }
    const codeRow = roomNode('[data-community-room-code-row]');
    codeRow.hidden = !code;
    roomNode('[data-community-room-code-rotate]').hidden = !code;
    roomNode('[data-community-room-code]').textContent = code || '';
    document.title = `${item.name} · Kontrat`;
  };

  // Dono mexe em qualquer pessoa; moderador só em membros comuns; ninguém mexe em si nem no dono.
  // O servidor decide; a tela só esconde o que a pessoa não pode usar. Dono e moderador têm todas; membro com cargo, só as do cargo.
  const can = (permission) => state.permissions.includes(permission);
  const ALL_PERMISSIONS = ['manage_channels', 'manage_rules', 'moderate_posts', 'manage_members', 'post_read_only'];
  const canManageMember = (row, viewerRole) => row.user_id !== state.viewer && row.role !== 'owner'
    && (viewerRole === 'owner' || (row.role === 'member' && (viewerRole === 'moderator' || can('manage_members'))));

  let memberSearchTimer = 0;
  let memberSearchToken = 0;
  // state.members é a lista da sala (menções); shownMembers é o que está na tela, com ou sem busca.
  const renderMembers = (rows, viewerRole) => {
    state.shownMembers = rows;
    roomNode('[data-community-room-members]').innerHTML = rows.map((row) => `
      <li class="community-room__member">
        <span class="community-room__avatar doke-avatar" data-community-profile="${escapeHtml(row.user_id)}" aria-hidden="true">${row.avatar_url ? `<img alt="" loading="lazy" src="${escapeHtml(row.avatar_url)}">` : escapeHtml(initials(personName(row)))}</span>
        <span class="community-room__member-info">
          <span class="community-room__member-name">${nameHtml(row.user_id, personName(row))}</span>
          ${row.role === 'member' ? (row.role_name ? `<span class="community-room__member-role">${escapeHtml(row.role_name)}</span>` : '') : `<span class="community-room__member-role">${escapeHtml(ROLE_LABELS[row.role] || '')}</span>`}
        </span>
        ${canManageMember(row, viewerRole) ? `<button class="doke-btn doke-btn--ghost doke-btn--sm" data-community-manage data-community-user="${escapeHtml(row.user_id)}" type="button">Gerenciar</button>` : ''}
      </li>`).join('') || '<li class="community-room__member-none">Ninguém encontrado.</li>';
  };

  const paintMembers = (rows, viewerRole) => {
    state.members = rows;
    window.clearTimeout(memberSearchTimer);
    memberSearchToken += 1;
    roomNode('[data-community-member-search]').value = '';
    renderMembers(rows, viewerRole);
  };

  const searchMembers = async () => {
    const room = state.room;
    if (!room) return;
    const term = roomNode('[data-community-member-search]').value.trim();
    const token = ++memberSearchToken;
    try {
      const rows = term ? await repository.members(room.id, term) : state.members;
      if (token !== memberSearchToken || state.room?.id !== room.id) return;
      renderMembers(rows, room.my_role);
    } catch (error) {
      console.warn('[DokeCommunity] membros', error);
      if (token === memberSearchToken) setRoomFeedback('Não foi possível buscar os membros.');
    }
  };

  const paintBans = (rows) => {
    roomNode('[data-community-room-bans]').hidden = !rows.length;
    roomNode('[data-community-room-bans-list]').innerHTML = rows.map((row) => `
      <li class="community-room__member" data-community-ban-user="${escapeHtml(row.user_id)}">
        <span class="community-room__member-name">${escapeHtml(personName(row))}</span>
        <button class="doke-btn doke-btn--ghost doke-btn--sm" data-community-unban type="button">Desbanir</button>
      </li>`).join('');
  };

  // Os mesmos emojis do Mensagens. Uma reação por pessoa; tocar na própria retira.
  const REACTIONS = ['👍', '❤️', '😂', '😮', '🙏'];
  const reactionsHtml = (row, member) => REACTIONS.filter((emoji) => row.reactions?.[emoji]).map((emoji) => (member
    ? `<button class="doke-chat-reaction" aria-label="Reagir com ${emoji}" aria-pressed="${row.my_reaction === emoji}" data-community-reaction="${emoji}" type="button">${emoji} ${row.reactions[emoji]}</button>`
    : `<span class="doke-chat-reaction">${emoji} ${row.reactions[emoji]}</span>`)).join('');
  // Trecho da publicação respondida; tocar leva até ela.
  const quoteHtml = (row) => (row.reply_to_id
    ? `<button class="community-room__quote" data-community-quote="${escapeHtml(row.reply_to_id)}" type="button"><strong>${escapeHtml(row.reply_author_name || 'Membro')}</strong><span>${escapeHtml(row.reply_body || (row.reply_has_image ? 'Imagem' : 'Anexo'))}</span></button>`
    : '');
  const commentLabel = (row) => (row.comment_count ? `Comentar · ${row.comment_count}` : 'Comentar');
  // Quem não é membro só lê: sem botões, só a contagem.
  const postActions = (row, item) => `<span class="doke-chat-reactions" data-community-reactions>${reactionsHtml(row, item.is_member)}</span>` + (item.is_member
    ? `<button data-community-post-reply type="button" hidden></button>
       <button class="doke-btn doke-btn--link" data-community-post-comments type="button"${row.comment_count ? '' : ' hidden'}>${commentLabel(row)}</button>`
    : `<span>${row.comment_count || 0} comentários</span>`);

  // Só é destacado o @ de quem está na lista de membros: é quem o banco avisa.
  const mentionHtml = (text) => escapeHtml(text).replace(/(^|[^a-z0-9._@])@([a-z0-9][a-z0-9._]{1,28}[a-z0-9])/gi, (found, before, handle) => (
    state.members.some((member) => member.username === handle.toLowerCase())
      ? `${before}<strong class="community-room__mention">@${handle}</strong>`
      : found));

  const commentHtml = (row, item) => `
    <div class="community-room__comment" data-community-comment-id="${escapeHtml(row.id)}">
      <strong>${nameHtml(row.author_id, personName(row))}</strong>
      <span>${mentionHtml(row.body)}</span>
      ${item.is_member ? '<button class="doke-btn doke-btn--link" data-community-comment-reply type="button">Responder</button>' : ''}
      ${(row.author_id === state.viewer || can('moderate_posts')) ? '<button class="doke-btn doke-btn--link" data-community-comment-remove type="button">Apagar</button>' : ''}
    </div>`;

  // O mesmo campo serve para comentar e para responder; a resposta leva o comentário de origem.
  const commentFormHtml = (fieldId, label, parentId = '') => `
    <form class="community-room__comment-form" data-community-comment-form${parentId ? ` data-parent-id="${escapeHtml(parentId)}"` : ''} novalidate>
      <label class="sr-only" for="${escapeHtml(fieldId)}">${escapeHtml(label)}</label>
      <input class="doke-input" id="${escapeHtml(fieldId)}" maxlength="500" name="body" placeholder="${escapeHtml(label)}" autocomplete="off" type="text">
      <button class="doke-btn doke-btn--primary doke-btn--sm" type="submit">Enviar</button>
    </form>`;

  // Um nível só: cada comentário principal com as respostas dele embaixo.
  const threadsHtml = (rows, item) => {
    const ids = new Set(rows.map((row) => row.id));
    const isReply = (row) => !!row.parent_id && ids.has(row.parent_id);
    return rows.filter((row) => !isReply(row)).map((row) => {
      const replies = rows.filter((reply) => reply.parent_id === row.id);
      return `
        <div class="community-room__thread">
          ${commentHtml(row, item)}
          ${replies.length ? `<div class="community-room__replies">${replies.map((reply) => commentHtml(reply, item)).join('')}</div>` : ''}
        </div>`;
    }).join('');
  };

  async function loadComments(postId) {
    const post = roomNode(`[data-community-post-id="${postId}"]`);
    if (!post || !state.room) return;
    const box = post.querySelector('[data-community-comments]');
    let rows = [];
    try { rows = await repository.comments(postId); } catch (error) { console.warn('[DokeCommunity]', error); return; }
    box.innerHTML = threadsHtml(rows, state.room) + (state.room.is_member ? commentFormHtml(`comment-${postId}`, 'Escreva um comentário') : '');
    box.hidden = false;
    const mine = state.posts.find((row) => row.id === postId);
    if (mine) {
      mine.comment_count = rows.length;
      post.querySelector('[data-community-post-comments]')?.replaceChildren(commentLabel(mine));
      post.querySelector('[data-community-post-comments]')?.toggleAttribute('hidden', !mine.comment_count);
    }
  }

  const POSTS_PAGE = 30;
  // Busca e ordem valem para a sala e o canal abertos.
  const DEFAULT_QUERY = Object.freeze({ search: '', sort: 'recent' });
  state.query = DEFAULT_QUERY;
  // Carregando ou falhou, dentro da própria área: sem isso a sala mostraria "não há nada" (ou o conteúdo anterior) no lugar.
  const showLoad = (name, status = null, message = '') => {
    const node = roomNode(`[data-community-load="${name}"]`);
    node.hidden = !status;
    node.innerHTML = status === 'loading' ? '<p class="doke-loading-state">Carregando...</p>'
      : status === 'error' ? `<div class="doke-error-state"><p>${escapeHtml(message)}</p><button class="doke-btn doke-btn--primary" data-load-retry type="button">Tentar novamente</button></div>`
        : '';
  };

  // A sala vazia só convida a publicar quem realmente pode.
  const emptyPostsText = (item) => {
    if (!item.is_member) return state.banned ? '' : 'Entre na comunidade para publicar.';
    const channel = state.channels.find((row) => row.id === state.channelId);
    return channel?.read_only && !can('post_read_only') ? 'Só quem cuida da comunidade publica neste canal.' : 'Seja a primeira pessoa a publicar.';
  };

  // Só o autor, ainda membro; em canal que virou só leitura, só quem publica nele. O servidor confere de novo.
  const canEditPost = (row, item) => !!state.viewer && row.author_id === state.viewer && !!item.is_member
    // Enquete com voto não muda de pergunta (o banco também recusa).
    && !(row.poll_votes || []).some(Boolean)
    && !(state.channels.find((channel) => channel.id === row.channel_id)?.read_only && !can('post_read_only'));

  // Os percentuais aparecem depois do voto; quem não é membro não vota e vê o resultado.
  const pollHtml = (row, item) => {
    if (!row.poll_options) return '';
    const counts = row.poll_votes || [];
    const total = counts.reduce((sum, count) => sum + count, 0);
    const voted = row.my_vote !== null && row.my_vote !== undefined;
    const results = voted || !item.is_member;
    return `<div class="community-room__poll" data-community-poll>${row.poll_options.map((label, index) => {
      const share = results && total ? Math.round(((counts[index] || 0) / total) * 100) : 0;
      return `<button class="community-room__option doke-btn doke-btn--outline" aria-pressed="${row.my_vote === index ? 'true' : 'false'}" data-poll-option="${index}" style="--community-poll-share: ${share}%" type="button"${item.is_member ? '' : ' disabled'}><span>${escapeHtml(label)}</span>${results ? `<span>${share}%</span>` : ''}</button>`;
    }).join('')}<span class="community-room__poll-total">${total} ${total === 1 ? 'voto' : 'votos'}</span></div>`;
  };

  const postImageHtml = (row) => (row.image_url
    // O link escondido é o "Baixar imagem" do menu; o servidor manda o arquivo como download.
    ? `<a class="community-room__image" href="${escapeHtml(row.image_url)}" rel="noopener" target="_blank"><img alt="Imagem da publicação" loading="lazy" src="${escapeHtml(row.image_url)}"></a><a data-community-post-download download hidden href="${escapeHtml(`${row.image_url}${row.image_url.includes('?') ? '&' : '?'}download=imagem`)}"></a>`
    : '');

  // Como no Mensagens: a conversa abre no fim, com a publicação mais recente junto da caixa de escrever.
  // No computador rola a própria conversa; no celular, a área da página.
  const scroller = () => {
    for (let node = roomNode('.community-room__stream'); node; node = node.parentElement) {
      if (node.scrollHeight > node.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
    }
    return document.scrollingElement;
  };
  const scrollToEnd = () => {
    const target = scroller();
    target.scrollTo({ top: target.scrollHeight, behavior: 'instant' });
  };
  const postTop = (id) => roomNode(`[data-community-post-id="${id}"]`)?.getBoundingClientRect().top;
  // O servidor entrega fixadas e depois as recentes primeiro; na tela as recentes descem.
  const screenOrder = (rows) => [...rows.filter((row) => row.pinned), ...rows.filter((row) => !row.pinned).reverse()];

  // A resposta em preparo vale só na sala e no canal em que começou.
  const replyScope = () => `${state.room?.id}:${state.channelId}`;
  const setReply = (row) => {
    state.reply = row ? { id: row.id, scope: replyScope() } : null;
    const box = roomNode('[data-community-post-reply-preview]');
    box.hidden = !row;
    if (!row) return;
    box.querySelector('strong').textContent = `Respondendo ${personName(row)}`;
    box.querySelector('span').textContent = row.body || row.file_name || 'Imagem';
  };

  const fileHtml = (row) => {
    if (!row.file_path) return '';
    if (row.file_kind === 'audio') return window.DokeChatAudio?.markup({ key: row.id, hasSource: true, ready: !!row.file_url, url: row.file_url, durationLabel: '00:00' }) || '';
    return `<div class="message-bubble__attachment">
          <span class="message-bubble__attachment-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 3.5h7l4 4v13H7z"></path><path d="M14 3.5v4h4"></path><path d="M9.5 13h5"></path><path d="M9.5 16h5"></path></svg></span>
          <span class="message-bubble__attachment-copy"><strong>${escapeHtml(row.file_name)}</strong><span>PDF</span></span>
          ${row.file_url ? `<a class="message-bubble__attachment-action doke-btn doke-btn--ghost doke-btn--sm" href="${escapeHtml(row.file_url)}" rel="noopener" target="_blank">Abrir</a>` : '<span class="message-bubble__attachment-status">Indisponível</span>'}
        </div>`;
  };

  const paintPosts = (rows, item, { more = rows.length >= POSTS_PAGE, toEnd = false } = {}) => {
    showLoad('posts');
    if (state.reply && state.reply.scope !== replyScope()) setReply(null);
    const playing = window.DokeChatAudio?.captureState(roomNode('[data-community-room-posts]'));
    state.posts = rows;
    roomNode('[data-community-room-posts-more]').hidden = !more;
    const canModerate = can('moderate_posts');
    roomNode('[data-community-room-posts]').innerHTML = screenOrder(rows).map((row) => `
      <article class="community-room__post" data-community-post-id="${escapeHtml(row.id)}"${row.pinned ? ' data-pinned="true"' : ''}${state.viewer && row.author_id === state.viewer ? ' data-mine="true"' : ''}>
        <span class="community-room__avatar doke-avatar" data-community-profile="${escapeHtml(row.author_id || '')}" aria-hidden="true">${row.author_avatar ? `<img alt="" loading="lazy" src="${escapeHtml(row.author_avatar)}">` : escapeHtml(initials(personName(row)))}</span>
        <div class="community-room__bubble">
        ${item.is_member || (state.viewer && row.author_id !== state.viewer) || canModerate || row.author_id === state.viewer ? '<button aria-haspopup="menu" aria-label="Opções da publicação" class="doke-chat-menu__trigger" data-chat-menu-trigger type="button"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m7 10 5 5 5-5"></path></svg></button>' : ''}
        ${row.pinned ? '<span class="community-room__pinned">Fixada</span>' : ''}
        <header>
          <strong>${nameHtml(row.author_id, personName(row))}</strong>
          <time datetime="${escapeHtml(row.created_at)}">${escapeHtml(formatDate(row.created_at))}</time>
          ${row.edited_at ? '<span class="community-room__edited">editada</span>' : ''}
        </header>
        ${quoteHtml(row)}
        <p data-community-post-body>${window.DokePublicationLink?.identify(row.body) ? '' : mentionHtml(row.body)}</p>
        ${pollHtml(row, item)}
        ${postImageHtml(row)}
        ${fileHtml(row)}
        <footer class="community-room__post-actions">
          ${postActions(row, item)}
          <span class="community-room__post-manage">
            ${canEditPost(row, item) ? '<button class="doke-btn doke-btn--link" data-community-post-edit type="button">Editar</button>' : ''}
            ${(row.author_id === state.viewer || canModerate) ? '<button class="doke-btn doke-btn--link" data-community-post-remove type="button">Apagar</button>' : ''}
            ${canModerate ? `<button class="doke-btn doke-btn--link" data-community-post-pin type="button">${row.pinned ? 'Desafixar' : 'Fixar'}</button>` : ''}
            ${(state.viewer && row.author_id !== state.viewer) ? '<button class="doke-btn doke-btn--link" data-community-post-report type="button">Denunciar</button>' : ''}
          </span>
        </footer>
        <div class="community-room__comments" data-community-comments hidden></div>
        </div>
      </article>`).join('');
    if (window.DokePublicationLink) {
      const bodyById = new Map(rows.map((row) => [String(row.id), row.body]));
      roomNode('[data-community-room-posts]').querySelectorAll('[data-community-post-body]').forEach((node) => {
        window.DokePublicationLink.render(node, bodyById.get(node.closest('[data-community-post-id]').dataset.communityPostId));
      });
    }
    window.DokeChatAudio?.restoreState(roomNode('[data-community-room-posts]'), playing);
    if (toEnd) {
      // Depois do quadro: a sala ainda está sendo montada (cabeçalho, caixa de escrever, salas).
      window.requestAnimationFrame(() => window.requestAnimationFrame(scrollToEnd));
      // Imagem só ganha altura depois de carregar.
      roomNode('[data-community-room-posts]').querySelectorAll('img').forEach((img) => { if (!img.complete) img.addEventListener('load', scrollToEnd, { once: true, signal }); });
    }
    state.openComments.forEach((postId) => { if (rows.some((row) => row.id === postId)) loadComments(postId); });
    roomNode('[data-community-room-posts-empty]').hidden = rows.length > 0;
    roomNode('[data-community-room-posts-empty] strong').textContent = state.query.search ? 'Nada encontrado' : 'Ainda não há publicações';
    roomNode('[data-community-room-posts-empty] span').textContent = state.query.search ? 'Tente outras palavras.' : emptyPostsText(item);
  };

  const loadRoom = async (id, preferredChannel) => {
    const [item] = await repository.list({ id, limit: 1 });
    if (!item) return null;
    const leader = item.my_role === 'owner' || item.my_role === 'moderator';
    // Sem os canais (falha na leitura) a sala ainda abre, com todas as publicações juntas.
    // Se a leitura das permissões falhar, dono e moderador seguem com as cinco; membro comum, com nenhuma (o servidor decide de qualquer jeito).
    const [channels, permissions, roles, serviceCategory] = await Promise.all([
      repository.channels(id).catch(() => []),
      item.is_member ? repository.myPermissions(id).catch(() => (leader ? ALL_PERMISSIONS : [])) : [],
      item.my_role === 'owner' ? repository.roles(id).catch(() => null) : [],
      repository.serviceCategory(id).catch(() => '')
    ]);
    item.service_category = serviceCategory;
    const channel = channels.find((row) => row.id === preferredChannel)
      || channels.find((row) => row.id === state.channelId) || channels.find((row) => row.is_default) || null;
    const [code, members, posts, bans, reports, banned, memberRoles] = await Promise.all([
      item.my_role === 'owner' || item.my_role === 'moderator' ? repository.inviteCode(id).catch(() => '') : '',
      item.is_member ? repository.members(id) : [],
      repository.posts(id, null, channel?.id || null, state.room?.id === id ? state.query : DEFAULT_QUERY),
      permissions.includes('manage_members') ? repository.bans(id).catch(() => []) : [],
      permissions.includes('moderate_posts') ? repository.reports(id).catch(() => null) : [],
      // Só quem não é membro pode estar banido; visitante sem login não pergunta.
      !item.is_member && state.viewer ? repository.myBan(id).catch(() => false) : false,
      // Só para pintar os nomes: se falhar, ficam sem cor.
      item.is_member ? repository.memberRoles(id).catch(() => []) : []
    ]);
    return { item, code, members, posts, bans, channels, channel, permissions, roles, reports, banned, memberRoles };
  };

  const paintRoom = (data) => {
    state.room = data.item;
    state.permissions = data.permissions || [];
    state.banned = data.banned === true;
    // null = a leitura falhou; a tela diz isso em vez de "nenhum".
    state.rolesFailed = data.roles === null;
    state.reportsFailed = data.reports === null;
    state.roles = data.roles || [];
    state.memberRoles = new Map();
    (data.memberRoles || []).forEach((row) => state.memberRoles.set(row.user_id, [...(state.memberRoles.get(row.user_id) || []), row]));
    closePerson();
    state.reports = data.reports || [];
    paintRoomHeader(data.item, data.code);
    paintMembers(data.members, data.item.my_role);
    paintBans(data.bans || []);
    connectLive(data.item);
    paintLive();
    state.channels = data.channels || [];
    state.channelId = data.channel?.id || null;
    paintPosts(data.posts, data.item, { toEnd: true });
    paintChannels();
    roomNode('.community-room__members').hidden = !data.item.is_member;
  };

  const ROOM_RELOAD_RETRY_DELAYS = [800, 1600];

  // A mesma sala nunca abre duas vezes ao mesmo tempo (o evento de sessão pode disparar várias vezes durante o carregamento).
  let roomOpeningId = null;

  async function openRoom(id, options) {
    if (!id || roomOpeningId === id) return;
    roomOpeningId = id;
    if (state.room?.id !== id) showRoomSkeleton(true, id);
    try {
      await openRoomNow(id, options);
    } finally {
      showRoomSkeleton(false);
      roomOpeningId = null;
    }
  }

  async function openRoomNow(id, { push = true } = {}) {
    if (!id || !isCurrent()) return;
    setRoomFeedback('');
    let data = null;
    let failed = false;
    // Ao recarregar a página a sessão pode chegar um instante depois e o servidor pode falhar uma vez:
    // tentar de novo evita cair no menu ou dizer que a comunidade não existe. Abrir pelo clique tenta uma vez só.
    const retries = push ? [] : ROOM_RELOAD_RETRY_DELAYS;
    for (let attempt = 0; attempt <= retries.length && !data; attempt += 1) {
      if (attempt) await new Promise((resolve) => window.setTimeout(resolve, retries[attempt - 1]));
      if (!isCurrent()) return;
      try {
        data = await loadRoom(id, !push ? new URLSearchParams(window.location.search).get('canal') : null);
        failed = false;
      } catch (error) {
        failed = true;
        console.warn('[DokeCommunity] Room failed.', error);
      }
    }
    if (failed) {
      toast('Não foi possível abrir a comunidade.');
      return;
    }
    if (!data) {
      toast('Essa comunidade não existe ou é só para quem tem o código.');
      if (new URLSearchParams(window.location.search).has('c')) closeRoom({ push: false, replace: true });
      return;
    }
    listingSections.forEach((node) => { node.hidden = true; });
    // A imagem escolhida não passa de uma comunidade para outra.
    if (state.room?.id !== data.item.id) { setDraftImage(null); closePostSearch(); }
    state.room = data.item;
    roomView.hidden = false;
    page.dataset.communityView = 'room';
    setDetails(false);
    setRoomPane('posts');
    paintRoom(data);
    setRoomHome(usesHome() && (push || !linkedChannel()));
    if (push) {
      const url = new URL(window.location.href);
      url.searchParams.set('c', id);
      url.searchParams.delete('canal');
      window.history.pushState({ community: id }, '', `${url.pathname}${url.search}${url.hash}`);
    }
    if (!splitView.matches) roomView.scrollIntoView?.({ block: 'start' });
  }

  function closeRoom({ push = true, replace = false } = {}) {
    showListing();
    if (push || replace) {
      const url = new URL(window.location.href);
      url.searchParams.delete('c');
      url.searchParams.delete('canal');
      window.history[replace ? 'replaceState' : 'pushState']({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
    refreshListing();
  }

  async function openRoomFromUrl() {
    const id = new URLSearchParams(window.location.search).get('c');
    if (id) await openRoom(id, { push: false });
  }

  window.addEventListener('popstate', () => {
    if (!isCurrent()) return;
    const id = new URLSearchParams(window.location.search).get('c');
    if (!id) { showListing(); return; }
    // Entre a capa e um chat da mesma sala não precisa carregar de novo.
    if (state.room?.id === id && usesHome()) {
      const channelId = linkedChannel();
      setRoomHome(!channelId);
      if (channelId && channelId !== state.channelId) openChannel(channelId);
      return;
    }
    openRoom(id, { push: false });
  }, { signal });

  roomNode('[data-community-room-posts-more]').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const oldest = state.posts[state.posts.length - 1];
    if (!oldest || !state.room) return;
    button.disabled = true;
    try {
      // Segue do mais antigo mostrado.
      const older = await repository.posts(state.room.id, oldest.created_at, state.channelId, { ...state.query, offset: state.posts.length });
      const shown = new Set(state.posts.map((row) => row.id));
      // As antigas entram por cima: a tela fica onde a pessoa estava.
      const anchor = screenOrder(state.posts).find((row) => !row.pinned)?.id;
      const before = postTop(anchor);
      paintPosts(state.posts.concat(older.filter((row) => !shown.has(row.id))), state.room, { more: older.length >= POSTS_PAGE });
      scroller().scrollBy({ top: postTop(anchor) - before, behavior: 'instant' });
    } catch (error) {
      console.warn('[DokeCommunity]', error);
      setRoomFeedback('Não foi possível carregar mais publicações.');
    } finally {
      button.disabled = false;
    }
  });

  // Regras: todos que veem a comunidade leem; dono e moderador editam. Quem confere a permissão é o servidor (save_community_rules).
  const RULES_MAX = 15;
  const rulesView = roomNode('[data-community-rules-view]');
  const rulesList = roomNode('[data-community-rules-list]');
  const rulesEmpty = roomNode('[data-community-rules-empty]');
  const rulesForm = roomNode('[data-community-rules-form]');
  const rulesEditor = roomNode('[data-community-rules-editor]');
  const rulesFeedback = roomNode('[data-community-rules-feedback]');
  const rulesEditButton = roomNode('[data-community-rules-edit]');
  const rulesAddButton = roomNode('[data-community-rules-add]');
  const rulesSaveButton = rulesForm.querySelector('[type="submit"]');
  const channelLabel = roomNode('[data-community-room-channel]');
  const sidebarList = find('[data-community-sidebar]').querySelector('.community-sidebar__room-list');
  const postForm = roomNode('[data-community-post-form]');
  const drawerRolesButton = find('[data-community-open-roles]');
  const rolesList = roomNode('[data-community-roles-list]');
  const roleNewForm = roomNode('[data-community-role-new]');
  const roleNewPerms = roomNode('[data-community-role-new-perms]');
  const rolesFeedback = roomNode('[data-community-roles-feedback]');
  const ROLES_MAX = 10;
  const PERMISSION_LABELS = [
    ['manage_channels', 'Gerenciar canais'],
    ['manage_rules', 'Editar as regras'],
    ['moderate_posts', 'Fixar e apagar publicações e comentários'],
    ['manage_members', 'Remover, banir e desbanir membros'],
    ['post_read_only', 'Publicar em canais só leitura']
  ];
  const drawerReportsButton = find('[data-community-open-reports]');
  const drawerLogButton = find('[data-community-open-log]');
  const logList = roomNode('[data-community-log-list]');
  const logEmpty = roomNode('[data-community-log-empty]');
  const reportsCount = find('[data-community-reports-count]');
  const reportsList = roomNode('[data-community-reports-list]');
  const reportsEmpty = roomNode('[data-community-reports-empty]');
  const reportsFeedback = roomNode('[data-community-reports-feedback]');
  const sidebarChannels = find('[data-community-sidebar-channels]');
  const drawerChannels = find('[data-community-drawer-channels]');
  const drawerChannelList = find('[data-community-drawer-channel-list]');
  const drawerChannelsButton = find('[data-community-open-channels]');
  const channelsList = roomNode('[data-community-channels-list]');
  const channelNewForm = roomNode('[data-community-channel-new]');
  const channelsFeedback = roomNode('[data-community-channels-feedback]');
  const readOnlyNote = roomNode('[data-community-room-readonly]');
  const CHANNELS_MAX = 10;
  let rulesRows = [];
  let rulesLoaded = false;
  let rulesToken = 0;
  // Moderação automática: só o dono vê e muda; quem recusa o texto é o banco.
  const filtersBox = roomNode('[data-community-filters]');
  const filtersForm = roomNode('[data-community-filters-form]');
  let filtersReady = false;
  const setFiltersFeedback = (message) => {
    const node = filtersForm.querySelector('[data-community-filters-feedback]');
    node.textContent = message;
    node.hidden = !message;
  };
  async function loadFilters() {
    const communityId = state.room?.id;
    const token = rulesToken;
    filtersReady = false;
    filtersBox.hidden = true;
    filtersForm.reset();
    setFiltersFeedback('');
    if (!communityId || state.room.my_role !== 'owner') return;
    const stale = () => token !== rulesToken || state.room?.id !== communityId;
    try {
      const saved = await repository.filters(communityId);
      if (stale()) return;
      filtersForm.elements.block_links.checked = !!saved?.block_links;
      filtersForm.elements.words.value = (saved?.blocked_words || []).join(', ');
      filtersReady = true;
      filtersBox.hidden = !rulesForm.hidden;
    } catch (error) {
      // Sem a leitura o formulário não aparece: salvar em cima apagaria a lista atual.
      console.warn('[DokeCommunity] filtros', error);
      if (!stale()) setRoomFeedback('Não foi possível carregar a moderação automática.');
    }
  }
  filtersForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = filtersForm.querySelector('[type="submit"]');
    const words = filtersForm.elements.words.value.split(/[,\n]/).map((word) => word.trim()).filter(Boolean);
    submit.disabled = true;
    setFiltersFeedback('');
    try {
      await repository.saveFilters(state.room.id, filtersForm.elements.block_links.checked, words);
      submit.textContent = 'Salvo';
      window.setTimeout(() => { submit.textContent = 'Salvar moderação'; }, 1600);
    } catch (error) {
      console.warn('[DokeCommunity] filtros', error);
      setFiltersFeedback(friendlyError(error));
    } finally {
      submit.disabled = false;
    }
  }, { signal });

  const canEditRules = () => can('manage_rules');
  const setRulesFeedback = (message) => {
    rulesFeedback.textContent = message || '';
    rulesFeedback.hidden = !message;
  };

  const paintRules = () => {
    rulesList.innerHTML = rulesRows.map((rule) => `
      <li class="community-rules__item">
        <strong>${escapeHtml(rule.title)}</strong>
        ${rule.body ? `<p>${escapeHtml(rule.body)}</p>` : ''}
      </li>`).join('');
    rulesEmpty.hidden = !rulesLoaded || rulesRows.length > 0;
    roomNode('[data-community-rules-empty-text]').textContent = canEditRules()
      ? 'Escreva as regras para quem entrar saber como a comunidade funciona.'
      : 'Quem cuida da comunidade ainda não escreveu as regras.';
    // Editar sem ter lido as regras abriria o editor vazio e salvar apagaria as que existem.
    rulesEditButton.hidden = !rulesLoaded || !canEditRules();
  };

  const showRulesForm = (editing) => {
    rulesView.hidden = editing;
    rulesForm.hidden = !editing;
    filtersBox.hidden = editing || !filtersReady;
    setRulesFeedback('');
  };

  const ruleRowHtml = (rule) => `
    <li class="community-rules__row" data-community-rule-row>
      <label class="doke-field"><span>Título da regra</span>
        <input autocomplete="off" class="doke-input" data-rule-title maxlength="80" type="text" value="${escapeHtml(rule?.title || '')}"></label>
      <label class="doke-field"><span>Explicação (opcional)</span>
        <textarea class="doke-textarea" data-rule-body maxlength="500" rows="2">${escapeHtml(rule?.body || '')}</textarea></label>
      <div class="community-rules__row-actions">
        <button class="doke-btn doke-btn--link" data-rule-up type="button">Subir</button>
        <button class="doke-btn doke-btn--link" data-rule-down type="button">Descer</button>
        <button class="doke-btn doke-btn--link" data-rule-remove type="button">Remover</button>
      </div>
    </li>`;

  const syncRulesEditor = () => {
    rulesAddButton.disabled = rulesEditor.children.length >= RULES_MAX;
    [...rulesEditor.children].forEach((row, index, rows) => {
      row.querySelector('[data-rule-up]').disabled = index === 0;
      row.querySelector('[data-rule-down]').disabled = index === rows.length - 1;
    });
  };

  async function loadRules() {
    const communityId = state.room?.id;
    if (!communityId) return;
    const token = ++rulesToken;
    rulesRows = [];
    rulesLoaded = false;
    paintRules();
    showLoad('rules', 'loading');
    try {
      const rows = await repository.rules(communityId);
      if (token !== rulesToken || state.room?.id !== communityId) return;
      rulesRows = rows || [];
      rulesLoaded = true;
      showLoad('rules');
      paintRules();
    } catch (error) {
      console.warn('[DokeCommunity] regras', error);
      if (token === rulesToken) showLoad('rules', 'error', 'Não foi possível carregar as regras.');
    }
  }

  // Canais: todos que veem a comunidade escolhem o canal; dono, moderador e equipe criam, renomeiam, fecham (só leitura) e excluem.
  // Quem confere a permissão é o servidor (create/update/delete_community_channel e o gatilho de publicação).
  const canManageChannels = () => can('manage_channels');
  const currentChannel = () => state.channels.find((row) => row.id === state.channelId) || state.channels.find((row) => row.is_default) || null;
  const channelItemHtml = (row, attribute) => `<li ${attribute}><button ${row.id === state.channelId && roomView.dataset.communityRoomPane === 'posts' ? 'aria-current="page"' : ''} class="community-room-link doke-btn doke-btn--ghost" data-channel-id="${row.id}" type="button"><span aria-hidden="true">#</span>${escapeHtml(row.name)}${row.read_only ? '<small>só leitura</small>' : ''}</button></li>`;
  const setChannelsFeedback = (message) => {
    channelsFeedback.textContent = message || '';
    channelsFeedback.hidden = !message;
  };

  const channelRowHtml = (row) => `
    <li class="community-channels__row" data-channel-row="${row.id}">
      <label class="doke-field"><span>Nome do canal</span>
        <input autocomplete="off" class="doke-input" data-channel-name maxlength="30" type="text" value="${escapeHtml(row.name)}"></label>
      <label class="community-channels__check"><input class="doke-checkbox" data-channel-readonly type="checkbox" ${row.read_only ? 'checked' : ''} ${row.is_default ? 'disabled' : ''}><span>Só leitura: só quem cuida da comunidade publica</span></label>
      ${row.is_default ? '<small class="community-channels__hint">Canal padrão: recebe as publicações dos canais excluídos. Pode mudar de nome, mas não fica só leitura.</small>' : ''}
      <div class="community-channels__actions">
        <button class="doke-btn doke-btn--outline" data-channel-save type="button">Salvar</button>
        ${row.is_default ? '' : '<button class="doke-btn doke-btn--ghost" data-channel-delete type="button">Excluir</button>'}
      </div>
    </li>`;

  function paintChannels() {
    const pane = roomView.dataset.communityRoomPane;
    const manager = canManageChannels();
    const isOwner = state.room?.my_role === 'owner';
    sidebarList.querySelectorAll('[data-community-channel-item]').forEach((node) => node.remove());
    sidebarList.insertAdjacentHTML('beforeend', state.channels.map((row) => channelItemHtml(row, 'data-community-channel-item')).join(''));
    drawerChannelList.innerHTML = state.channels.map((row) => channelItemHtml(row, '')).join('');
    drawerChannels.hidden = state.channels.length === 0;
    sidebarChannels.hidden = !manager;
    const moderator = can('moderate_posts');
    drawerReportsButton.hidden = !moderator;
    const seesLog = moderator || can('manage_members');
    drawerLogButton.hidden = !seesLog;
    reportsCount.hidden = !state.reports.length;
    reportsCount.textContent = state.reports.length >= 50 ? '50+' : String(state.reports.length);
    drawerReportsButton.textContent = state.reports.length ? `Denúncias (${reportsCount.textContent})` : 'Denúncias';
    find('[data-community-admin]').hidden = !(isOwner || moderator || seesLog);
    drawerRolesButton.hidden = !isOwner;
    drawerChannelsButton.hidden = !manager;
    find('[data-community-open-neighbors]').hidden = !(state.room?.is_member && state.room.category === 'condominios');
    sidebarChannels?.setAttribute('aria-current', pane === 'channels' ? 'page' : 'false');
    const channel = currentChannel();
    channelLabel.textContent = channel?.name || 'Publicações';
    // Só leitura: quem não gerencia vê o aviso no lugar da caixa de escrever. O servidor também recusa.
    const member = !!state.room?.is_member;
    const locked = !!channel?.read_only && !can('post_read_only');
    postForm.hidden = !member || locked;
    readOnlyNote.hidden = !(member && locked);
    if (pane === 'roles') paintRoles();
    if (pane === 'reports') paintReports();
    if (pane === 'channels') {
      channelsList.innerHTML = state.channels.map(channelRowHtml).join('');
      channelNewForm.querySelector('[type="submit"]').disabled = state.channels.length >= CHANNELS_MAX;
    }
  }

  // Denúncias: quem pode moderar publicações vê e decide as da própria comunidade; o servidor confere de novo.
  const setReportsFeedback = (message) => {
    reportsFeedback.textContent = message || '';
    reportsFeedback.hidden = !message;
  };
  function paintReports() {
    showLoad('reports', state.reportsFailed ? 'error' : null, 'Não foi possível carregar as denúncias.');
    reportsEmpty.hidden = state.reportsFailed || state.reports.length > 0;
    reportsList.innerHTML = state.reports.map((row) => `
      <li class="community-reports__row" data-report-id="${escapeHtml(row.report_id)}">
        <p class="community-reports__author">${escapeHtml(personName({ display_name: row.author_name, username: row.author_username }))}<time datetime="${escapeHtml(row.reported_at)}">${escapeHtml(formatDate(row.reported_at))}</time></p>
        <blockquote class="community-reports__post">${escapeHtml(row.body)}</blockquote>
        ${row.poll_options ? `<p class="community-reports__reason"><strong>Enquete:</strong> ${escapeHtml(row.poll_options.join(' · '))}</p>` : ''}
        ${postImageHtml(row)}
        <p class="community-reports__reason"><strong>Motivo:</strong> ${escapeHtml(row.reason)}</p>
        <div class="community-reports__actions">
          <button class="doke-btn doke-btn--primary" data-report-hide type="button">Ocultar publicação</button>
          <button class="doke-btn doke-btn--outline" data-report-ignore type="button">Ignorar</button>
        </div>
      </li>`).join('');
  }

  // Cargos: só o dono cria e dá cargos (o servidor confere em create/update/delete/assign_community_role).
  const setRolesFeedback = (message) => {
    rolesFeedback.textContent = message || '';
    rolesFeedback.hidden = !message;
  };
  const ROLE_COLORS = [['', 'Padrão'], ['#1f5f99', 'Azul'], ['#0f7a6c', 'Verde-água'], ['#2e7d32', 'Verde'], ['#8a5a00', 'Mostarda'], ['#b4531a', 'Laranja'], ['#b3261e', 'Vermelho'], ['#ad1457', 'Rosa'], ['#6a3fb5', 'Roxo']];
  const colorChoices = (group, selected) => `<fieldset class="community-roles__colors"><legend>Cor do nome</legend>${ROLE_COLORS.map(([value, label]) => `
      <label title="${label}"${roleStyle(value)}><input aria-label="${label}" data-role-color name="role-color-${escapeHtml(group)}" type="radio" value="${value}" ${value === (selected || '') ? 'checked' : ''}><span></span></label>`).join('')}</fieldset>`;
  const checkedColor = (scope) => scope.querySelector('[data-role-color]:checked')?.value || '';
  const permissionChecks = (selected = []) => PERMISSION_LABELS.map(([key, label]) => `
      <label class="community-roles__check"><input class="doke-checkbox" data-role-permission="${key}" type="checkbox" ${selected.includes(key) ? 'checked' : ''}><span>${label}</span></label>`).join('');
  const checkedPermissions = (scope) => [...scope.querySelectorAll('[data-role-permission]')].filter((box) => box.checked).map((box) => box.dataset.rolePermission);

  function paintRoles() {
    showLoad('roles', state.rolesFailed ? 'error' : null, 'Não foi possível carregar os cargos.');
    roleNewForm.hidden = state.rolesFailed;
    rolesList.innerHTML = state.roles.map((role) => `
      <li class="community-roles__row" data-role-row="${role.id}">
        <label class="doke-field"><span>Nome do cargo</span>
          <input autocomplete="off" class="doke-input" data-role-name maxlength="24" type="text" value="${escapeHtml(role.name)}"></label>
        ${colorChoices(role.id, role.color)}
        <div class="community-roles__perms">${permissionChecks(role.permissions || [])}</div>
        <small class="community-roles__hint">${role.member_count ? `${role.member_count} ${role.member_count === 1 ? 'membro tem' : 'membros têm'} este cargo.` : 'Ninguém tem este cargo ainda.'}</small>
        <div class="community-roles__actions">
          <button class="doke-btn doke-btn--outline" data-role-save type="button">Salvar</button>
          <button class="doke-btn doke-btn--ghost" data-role-delete type="button">Excluir</button>
        </div>
      </li>`).join('');
    roleNewPerms.innerHTML = roleNewPerms.children.length ? roleNewPerms.innerHTML : colorChoices('new', '') + permissionChecks();
    roleNewForm.querySelector('[type="submit"]').disabled = state.roles.length >= ROLES_MAX;
  }

  // O servidor manda o código da ação; o texto é montado aqui.
  const LOG_TEXT = {
    post_hidden: (who) => `ocultou uma publicação de ${who}`,
    post_deleted: (who) => `apagou uma publicação de ${who}`,
    comment_deleted: (who) => `apagou um comentário de ${who}`,
    report_dismissed: (who) => `ignorou uma denúncia contra ${who}`,
    member_removed: (who) => `removeu ${who}`,
    member_banned: (who) => `baniu ${who}`,
    member_unbanned: (who) => `desbaniu ${who}`,
    moderator_added: (who) => `deu a moderação a ${who}`,
    moderator_removed: (who) => `tirou a moderação de ${who}`,
    ownership_transferred: (who) => `passou a comunidade para ${who}`,
    cargo_assigned: (who, detail) => `deu o cargo ${detail} a ${who}`,
    cargo_removed: (who, detail) => `tirou o cargo ${detail} de ${who}`
  };
  const LOG_EXCERPT = ['post_hidden', 'post_deleted', 'comment_deleted'];
  let logToken = 0;
  function paintLog(rows) {
    logList.innerHTML = rows.map((row) => {
      const actor = personName({ display_name: row.actor_name, username: row.actor_username });
      const target = personName({ display_name: row.target_name, username: row.target_username });
      const text = LOG_TEXT[row.action]?.(target, row.detail || '') || 'fez uma alteração';
      return `
      <li class="community-log__row">
        <p class="community-log__entry"><span><strong>${escapeHtml(actor)}</strong> ${escapeHtml(text)}</span><time datetime="${escapeHtml(row.created_at)}">${escapeHtml(formatDate(row.created_at))}</time></p>
        ${LOG_EXCERPT.includes(row.action) && row.detail ? `<blockquote class="community-log__excerpt">${escapeHtml(row.detail)}</blockquote>` : ''}
      </li>`;
    }).join('');
  }
  async function loadLog() {
    const id = state.room?.id;
    if (!id) return;
    const token = ++logToken;
    paintLog([]);
    logEmpty.hidden = true;
    showLoad('log', 'loading');
    try {
      const rows = await repository.modLog(id);
      if (token !== logToken || state.room?.id !== id) return;
      showLoad('log');
      paintLog(rows);
      logEmpty.hidden = rows.length > 0;
    } catch (error) {
      if (token !== logToken || state.room?.id !== id) return;
      showLoad('log', 'error', 'Não foi possível carregar o registro.');
    }
  }

  // Eventos: quem modera cria, edita e exclui; membro confirma presença. O banco confere tudo.
  const eventsList = roomNode('[data-community-events-list]');
  const eventsEmpty = roomNode('[data-community-events-empty]');
  const eventsNew = roomNode('[data-community-events-new]');
  const eventsEditor = roomNode('[data-community-events-editor]');
  const eventForm = roomNode('[data-community-events-form]');
  let eventRows = [];
  let eventsToken = 0;
  let editingEvent = '';
  const setEventsFeedback = (message) => {
    const node = roomNode('[data-community-events-feedback]');
    node.textContent = message;
    node.hidden = !message;
  };
  const eventWhen = (value) => new Date(value).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  // O campo datetime-local trabalha no horário do aparelho.
  const localInput = (value) => {
    const date = new Date(value);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };
  const eventDate = (value) => {
    const date = new Date(value);
    return `<span class="community-events__date" aria-hidden="true"><strong>${date.getDate()}</strong><small>${date.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}</small></span>`;
  };
  // O próximo encontro fica à vista no topo da conversa; tocar nele abre os eventos.
  const nextEvent = roomNode('[data-community-next-event]');
  const nextEventOpen = roomNode('[data-community-next-event-open]');
  // Fechado, o aviso daquele evento fica guardado neste aparelho e volta no dia seguinte.
  const dismissKey = (id) => `doke:community-next-event:${id}`;
  const dismissMark = (eventId) => `${eventId}:${new Date().toDateString()}`;
  let nextEventId = '';
  async function refreshNextEvent() {
    const id = state.room?.id;
    nextEvent.hidden = true;
    if (!id || !state.room.is_member) return;
    try {
      const [row] = await repository.events(id);
      if (!row || state.room?.id !== id) return;
      let dismissed = '';
      try { dismissed = window.localStorage.getItem(dismissKey(id)); } catch (_) { /* sem armazenamento o aviso só aparece */ }
      if (dismissed === dismissMark(row.id)) return;
      nextEventId = row.id;
      nextEventOpen.innerHTML = `${eventDate(row.starts_at)}<span><strong>${escapeHtml(row.title)}</strong><small>${escapeHtml([eventWhen(row.starts_at), row.place].filter(Boolean).join(' · '))}</small></span>`;
      nextEvent.hidden = false;
    } catch (error) {
      console.warn('[DokeCommunity] próximo evento', error);
    }
  }
  nextEventOpen.addEventListener('click', () => setRoomPane('events'), { signal });
  roomNode('[data-community-next-event-close]').addEventListener('click', () => {
    nextEvent.hidden = true;
    try { window.localStorage.setItem(dismissKey(state.room?.id), dismissMark(nextEventId)); } catch (_) { /* volta na próxima visita */ }
  }, { signal });
  const showEventForm = (row = null, open = !!row) => {
    eventForm.reset();
    editingEvent = row?.id || '';
    eventsEditor.hidden = !open;
    eventsNew.hidden = open || !can('moderate_posts');
    if (row) {
      eventForm.elements.title.value = row.title;
      eventForm.elements.starts_at.value = localInput(row.starts_at);
      eventForm.elements.place.value = row.place;
      eventForm.elements.description.value = row.description;
    }
    if (open) eventForm.elements.title.focus();
  };
  function paintEvents() {
    const member = !!state.room?.is_member;
    const manager = can('moderate_posts');
    eventsList.innerHTML = eventRows.map((row) => `
      <li class="community-events__row" data-event-id="${escapeHtml(row.id)}">
        <div class="community-events__summary">
          ${eventDate(row.starts_at)}
          <div>
            <strong>${escapeHtml(row.title)}</strong>
            <time datetime="${escapeHtml(row.starts_at)}">${escapeHtml(eventWhen(row.starts_at))}</time>
            ${row.place ? `<span>${escapeHtml(row.place)}</span>` : ''}
            <small class="community-events__hint">${row.going_count ? `${row.going_count} ${row.going_count === 1 ? 'pessoa vai' : 'pessoas vão'}` : 'Ninguém confirmou ainda'}</small>
          </div>
        </div>
        ${row.description ? `<p>${escapeHtml(row.description)}</p>` : ''}
        <div class="community-events__actions">
          ${member ? `<button class="doke-btn doke-btn--${row.going_by_me ? 'outline' : 'primary'} doke-btn--sm" aria-pressed="${row.going_by_me ? 'true' : 'false'}" data-event-going type="button">${row.going_by_me ? 'Não vou mais' : 'Vou'}</button>` : ''}
          ${manager ? '<button class="doke-btn doke-btn--ghost doke-btn--sm" data-event-edit type="button">Editar</button><button class="doke-btn doke-btn--ghost doke-btn--sm" data-event-delete type="button">Excluir</button>' : ''}
        </div>
      </li>`).join('');
    eventsEmpty.hidden = eventRows.length > 0;
  }
  async function loadEvents({ keep = false } = {}) {
    const id = state.room?.id;
    if (!id) return;
    const token = ++eventsToken;
    if (!keep) {
      eventRows = [];
      eventsList.innerHTML = '';
      eventsEmpty.hidden = true;
      setEventsFeedback('');
      showEventForm();
      showLoad('events', 'loading');
    }
    try {
      const rows = await repository.events(id);
      if (token !== eventsToken || state.room?.id !== id) return;
      eventRows = rows;
      showLoad('events');
      paintEvents();
    } catch (error) {
      console.warn('[DokeCommunity] eventos', error);
      if (token === eventsToken && state.room?.id === id) showLoad('events', 'error', 'Não foi possível carregar os eventos.');
    }
  }
  eventsNew.addEventListener('click', () => showEventForm(null, true), { signal });
  roomNode('[data-community-events-cancel]').addEventListener('click', () => { setEventsFeedback(''); showEventForm(); }, { signal });
  eventForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fields = eventForm.elements;
    const title = fields.title.value.trim();
    const starts = new Date(fields.starts_at.value);
    // Sem a hora o campo do navegador volta vazio, mesmo com a data preenchida.
    if (!fields.starts_at.value) {
      setEventsFeedback('Preencha a data e a hora do evento.');
      return;
    }
    if (title.length < 3 || Number.isNaN(starts.getTime()) || starts <= new Date()) {
      setEventsFeedback(friendlyError(new Error('DOKE_COMMUNITY_INVALID_EVENT')));
      return;
    }
    const submit = eventForm.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await repository.saveEvent(state.room.id, editingEvent, { title, startsAt: starts.toISOString(), place: fields.place.value.trim(), description: fields.description.value.trim() });
      setEventsFeedback('');
      showEventForm();
      await loadEvents({ keep: true });
    } catch (error) {
      console.warn('[DokeCommunity] eventos', error);
      setEventsFeedback(friendlyError(error));
    } finally {
      submit.disabled = false;
    }
  }, { signal });
  eventsList.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-event-going], [data-event-edit], [data-event-delete]');
    const row = eventRows.find((item) => item.id === button?.closest('[data-event-id]')?.dataset.eventId);
    if (!row) return;
    if (button.matches('[data-event-edit]')) { setEventsFeedback(''); showEventForm(row); return; }
    button.disabled = true;
    try {
      if (button.matches('[data-event-delete]')) {
        const confirmed = await window.DokeDialog?.confirm('O evento e as confirmações de presença somem para todos.', { title: 'Excluir este evento?', confirmText: 'Excluir', danger: true });
        if (!confirmed) return;
        await repository.deleteEvent(row.id);
        if (editingEvent === row.id) showEventForm();
      } else {
        await repository.attendEvent(row.id, !row.going_by_me);
      }
      setEventsFeedback('');
      await loadEvents({ keep: true });
    } catch (error) {
      console.warn('[DokeCommunity] eventos', error);
      setEventsFeedback(friendlyError(error));
    } finally {
      button.disabled = false;
    }
  }, { signal });

  // Indicados pelos vizinhos (condomínio): o banco só entrega a membro e nunca diz quem indicou.
  const neighborsList = roomNode('[data-community-neighbors-list]');
  const neighborsEmpty = roomNode('[data-community-neighbors-empty]');
  const neighborsFilters = roomNode('[data-community-neighbors-filters]');
  const neighborsFeedback = roomNode('[data-community-neighbors-feedback]');
  let neighborRows = [];
  let neighborCategory = '';
  let neighborsToken = 0;
  function paintNeighbors() {
    const categories = [...new Set(neighborRows.map((row) => row.category).filter(Boolean))];
    if (!categories.includes(neighborCategory)) neighborCategory = '';
    neighborsFilters.hidden = categories.length < 2;
    neighborsFilters.innerHTML = ['', ...categories].map((value) => `<button class="doke-btn doke-filter-chip${value === neighborCategory ? ' is-active' : ''}" aria-pressed="${value === neighborCategory}" data-neighbor-filter="${escapeHtml(value)}" type="button">${escapeHtml(value || 'Todos')}</button>`).join('');
    neighborsList.innerHTML = neighborRows.filter((row) => !neighborCategory || row.category === neighborCategory).map((row) => {
      const facts = [row.category, row.rating ? `nota ${Number(row.rating).toLocaleString('pt-BR', { minimumFractionDigits: 1 })}` : '', `${row.neighbors} ${Number(row.neighbors) === 1 ? 'vizinho indica' : 'vizinhos indicam'}`].filter(Boolean).join(', ');
      return `
      <li class="community-neighbors__row" data-professional-id="${escapeHtml(row.professional_id)}">
        <strong>${escapeHtml(row.name)}</strong>
        <span>${escapeHtml(facts)}</span>
        <div class="community-neighbors__actions">
          <a class="doke-btn doke-btn--outline" href="perfil.html?id=${encodeURIComponent(row.professional_id)}">Ver perfil</a>
          ${row.by_me ? '<button class="doke-btn doke-btn--ghost" data-neighbor-remove type="button">Retirar minha indicação</button>' : ''}
        </div>
      </li>`;
    }).join('');
    neighborsEmpty.hidden = neighborRows.length > 0;
  }
  async function loadNeighbors({ keep = false } = {}) {
    const id = state.room?.id;
    if (!id) return;
    const token = ++neighborsToken;
    if (!keep) {
      neighborRows = [];
      neighborCategory = '';
      neighborsList.innerHTML = '';
      neighborsFilters.hidden = true;
      neighborsEmpty.hidden = true;
      neighborsFeedback.hidden = true;
      showLoad('neighbors', 'loading');
    }
    try {
      const rows = await repository.recommendations(id);
      if (token !== neighborsToken || state.room?.id !== id) return;
      neighborRows = rows;
      showLoad('neighbors');
      paintNeighbors();
    } catch (error) {
      console.warn('[DokeCommunity] indicados', error);
      if (token === neighborsToken && state.room?.id === id) showLoad('neighbors', 'error', 'Não foi possível carregar as indicações.');
    }
  }
  neighborsFilters.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-neighbor-filter]');
    if (!chip) return;
    neighborCategory = chip.dataset.neighborFilter;
    paintNeighbors();
  }, { signal });
  neighborsList.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-neighbor-remove]');
    if (!button) return;
    button.disabled = true;
    try {
      await repository.removeRecommendation(state.room.id, button.closest('[data-professional-id]').dataset.professionalId);
      neighborsFeedback.hidden = true;
      await loadNeighbors({ keep: true });
    } catch (error) {
      console.warn('[DokeCommunity] indicados', error);
      neighborsFeedback.textContent = 'Não foi possível retirar agora. Tente novamente.';
      neighborsFeedback.hidden = false;
      button.disabled = false;
    }
  }, { signal });

  // Clique no nome ou na foto abre o perfil. perfil.html leva quem é cliente ao perfil de cliente.
  const profileUrl = (userId) => `perfil.html?id=${encodeURIComponent(userId)}`;
  // Cartão da pessoa: botão direito (ou toque longo) no nome, na foto ou na linha de membro. Dono marca os cargos ali mesmo.
  let personCard = null;
  function closePerson() { personCard?.remove(); personCard = null; }
  function openPerson(userId, x, y) {
    closePerson();
    const member = state.members.find((row) => row.user_id === userId) || state.shownMembers?.find((row) => row.user_id === userId);
    const roles = state.memberRoles.get(userId) || [];
    const source = roomView.querySelector(`[data-community-name="${CSS.escape(userId)}"]`);
    const rank = member && member.role !== 'member' ? ROLE_LABELS[member.role] : '';
    const editable = state.room?.my_role === 'owner' && !rank && state.roles.length;
    personCard = document.createElement('div');
    personCard.className = 'community-person doke-menu-surface';
    personCard.setAttribute('role', 'dialog');
    personCard.setAttribute('aria-label', 'Cargos');
    const photo = member?.avatar_url || roomView.querySelector(`[data-community-profile="${CSS.escape(userId)}"] img`)?.src || '';
    const name = source?.textContent || '';
    personCard.innerHTML = `<a class="community-person__head" href="${profileUrl(userId)}"><span class="community-room__avatar doke-avatar" aria-hidden="true">${photo ? `<img alt="" src="${escapeHtml(photo)}">` : escapeHtml(initials(name))}</span><strong>${escapeHtml(name)}</strong></a>${rank ? `<span class="doke-chip">${escapeHtml(rank)}</span>` : ''}
      ${editable ? roleChecks(userId) : roles.map((row) => `<span class="community-person__role"${roleStyle(row.color)}><span class="community-roles__dot"></span>${escapeHtml(row.name)}</span>`).join('') || (rank ? '' : '<span class="community-roles__hint">Sem cargo.</span>')}`;
    document.body.appendChild(personCard);
    personCard.style.left = `${Math.max(8, Math.min(x, window.innerWidth - personCard.offsetWidth - 8))}px`;
    personCard.style.top = `${Math.max(8, Math.min(y, window.innerHeight - personCard.offsetHeight - 8))}px`;
    personCard.addEventListener('change', async (event) => {
      const box = event.target.closest('[data-person-role]');
      if (!box) return;
      box.disabled = true;
      try {
        await repository.assignRole(state.room.id, userId, box.dataset.personRole, !box.checked);
        await reloadRoom();
        openPerson(userId, x, y);
      } catch (error) {
        console.warn('[DokeCommunity] cargo', error);
        closePerson();
        setRoomFeedback(friendlyError(error));
      }
    });
  }
  const personIdOf = (target) => {
    const node = target.closest('[data-community-name], [data-community-profile]') || target.closest('.community-room__member')?.querySelector('[data-community-name]');
    return node?.dataset.communityName || node?.dataset.communityProfile || '';
  };
  // Na captura: o nome fica dentro do balão, que tem o próprio menu de botão direito.
  roomView.addEventListener('contextmenu', (event) => {
    const userId = personIdOf(event.target);
    if (!userId || !state.room?.is_member) return;
    event.preventDefault();
    event.stopPropagation();
    openPerson(userId, event.clientX, event.clientY);
  }, { capture: true, signal });
  roomView.addEventListener('click', (event) => {
    const node = event.target.closest('[data-community-name], [data-community-profile]');
    const userId = node?.dataset.communityName || node?.dataset.communityProfile;
    if (!userId) return;
    closePerson();
    if (typeof window.DokeNavigate === 'function') window.DokeNavigate(profileUrl(userId));
    else window.location.assign(profileUrl(userId));
  }, { signal });
  document.addEventListener('pointerdown', (event) => { if (personCard && !personCard.contains(event.target)) closePerson(); }, { signal });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closePerson(); }, { signal });
  signal.addEventListener('abort', closePerson, { once: true });

  // Regras, canais, cargos, denúncias, registro, eventos e indicados abrem num modal sobre a conversa.
  // A camada fica abaixo das confirmações (system-dialog), que podem abrir por cima dela.
  const PANE_TITLES = { rules: 'Regras da comunidade', channels: 'Canais', roles: 'Cargos', reports: 'Denúncias', log: 'Registro', events: 'Eventos', neighbors: 'Indicados pelos vizinhos' };
  const paneModal = roomNode('[data-community-pane-modal]');
  let paneReturnFocus = null;
  const paintPaneModal = (pane) => {
    const open = pane !== 'posts';
    paneModal.querySelector('[data-community-pane-title]').textContent = PANE_TITLES[pane] || '';
    if (open && !paneModal.open) {
      paneReturnFocus = document.activeElement;
      paneModal.showModal();
      document.body.classList.add('doke-system-dialog-open');
      paneModal.querySelector('[data-community-pane-body]').scrollTop = 0;
    } else if (!open && paneModal.open) {
      paneModal.close();
      if (!entryDialogs.some((dialog) => dialog.open)) document.body.classList.remove('doke-system-dialog-open');
      if (paneReturnFocus?.isConnected) paneReturnFocus.focus({ preventScroll: true });
    }
  };
  paneModal.addEventListener('click', (event) => {
    if (event.target === paneModal || event.target.closest('[data-community-pane-close]')) setRoomPane('posts');
  }, { signal });
  paneModal.addEventListener('cancel', (event) => { event.preventDefault(); setRoomPane('posts'); }, { signal });
  signal.addEventListener('abort', () => { if (paneModal.open) paneModal.close(); document.body.classList.remove('doke-system-dialog-open'); }, { once: true });

  function setRoomPane(pane) {
    const rules = pane === 'rules';
    roomView.dataset.communityRoomPane = pane;
    paintPaneModal(pane);
    // Ao entrar na sala ou fechar uma tela, o aviso do próximo evento é atualizado.
    if (pane === 'posts' && page.dataset.communityView === 'room') refreshNextEvent();
    paintChannels();
    if (!rules) { rulesToken += 1; }
    if (pane === 'channels') { setDetails(false); setRoomFeedback(''); setChannelsFeedback(''); }
    if (pane === 'roles') { setDetails(false); setRoomFeedback(''); setRolesFeedback(''); }
    if (pane === 'reports') { setDetails(false); setRoomFeedback(''); setReportsFeedback(''); }
    if (pane === 'log') { setDetails(false); setRoomFeedback(''); loadLog(); }
    if (pane === 'events') { setDetails(false); setRoomFeedback(''); loadEvents(); }
    if (pane === 'neighbors') { setDetails(false); setRoomFeedback(''); loadNeighbors(); }
    if (!rules) return;
    setDetails(false);
    setRoomFeedback('');
    showRulesForm(false);
    loadRules().then(loadFilters);
  }

  let postsToken = 0;
  async function refreshPosts() {
    const room = state.room;
    if (!room) return;
    const channelId = state.channelId;
    const query = state.query;
    const token = ++postsToken;
    // As publicações anteriores saem já: não podem ficar sob o nome do canal ou da busca nova.
    paintPosts([], room);
    roomNode('[data-community-room-posts-empty]').hidden = true;
    showLoad('posts', 'loading');
    try {
      const rows = await repository.posts(room.id, null, channelId, query);
      if (token !== postsToken || state.room?.id !== room.id || state.channelId !== channelId) return;
      paintPosts(rows, room, { toEnd: true });
    } catch (error) {
      console.warn('[DokeCommunity] publicações', error);
      if (token === postsToken) showLoad('posts', 'error', 'Não foi possível carregar as publicações.');
    }
  }

  function openChannel(channelId) {
    if (!state.room) return undefined;
    state.channelId = channelId;
    closePostSearch();
    setDetails(false);
    setRoomFeedback('');
    setRoomPane('posts');
    return refreshPosts();
  }

  const postSearchForm = find('[data-community-room-search]');
  const postSearchToggle = find('[data-community-room-search-toggle]');
  let postSearchTimer = 0;
  // Fecha e zera; devolve se a lista estava filtrada ou reordenada.
  function closePostSearch() {
    const active = state.query !== DEFAULT_QUERY;
    window.clearTimeout(postSearchTimer);
    state.query = DEFAULT_QUERY;
    postSearchForm.hidden = true;
    postSearchToggle.setAttribute('aria-expanded', 'false');
    postSearchForm.reset();
    return active;
  }
  const applyPostSearch = () => {
    window.clearTimeout(postSearchTimer);
    const search = postSearchForm.elements.search.value.trim();
    const next = search ? { ...DEFAULT_QUERY, search } : DEFAULT_QUERY;
    if (next.search === state.query.search) return;
    state.query = next;
    refreshPosts();
  };
  const dismissPostSearch = () => {
    if (closePostSearch()) refreshPosts();
    postSearchToggle.focus();
  };
  postSearchToggle.addEventListener('click', () => {
    if (!postSearchForm.hidden) { dismissPostSearch(); return; }
    postSearchForm.hidden = false;
    postSearchToggle.setAttribute('aria-expanded', 'true');
    postSearchForm.elements.search.focus();
  }, { signal });
  postSearchForm.elements.search.addEventListener('input', () => {
    window.clearTimeout(postSearchTimer);
    postSearchTimer = window.setTimeout(applyPostSearch, 350);
  }, { signal });
  postSearchForm.addEventListener('submit', (event) => { event.preventDefault(); applyPostSearch(); }, { signal });
  postSearchForm.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    dismissPostSearch();
  }, { signal });
  postSearchForm.querySelector('[data-community-room-search-close]').addEventListener('click', dismissPostSearch, { signal });

  const refreshChannels = async (message) => {
    await reloadRoom();
    setChannelsFeedback(message || '');
  };


  const onChannelClick = (event) => {
    const button = event.target.closest('[data-channel-id]');
    if (!button) return;
    if (page.dataset.communityHome === 'true') {
      const url = new URL(window.location.href);
      url.searchParams.set('canal', button.dataset.channelId);
      window.history.pushState({ community: state.room?.id, fromHome: true }, '', `${url.pathname}${url.search}${url.hash}`);
      setRoomHome(false);
    }
    openChannel(button.dataset.channelId);
  };
  sidebarList.addEventListener('click', onChannelClick, { signal });
  drawerChannelList.addEventListener('click', onChannelClick, { signal });
  sidebarChannels?.addEventListener('click', () => { setRoomHome(false); setRoomPane('channels'); }, { signal });
  drawerReportsButton?.addEventListener('click', () => setRoomPane('reports'), { signal });
  find('[data-community-open-events]')?.addEventListener('click', () => setRoomPane('events'), { signal });
  find('[data-community-open-neighbors]').addEventListener('click', () => setRoomPane('neighbors'), { signal });
  drawerLogButton?.addEventListener('click', () => setRoomPane('log'), { signal });
  reportsList.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-report-hide], [data-report-ignore]');
    const row = button?.closest('[data-report-id]');
    if (!row) return;
    const hide = button.matches('[data-report-hide]');
    if (hide) {
      const confirmed = await window.DokeDialog?.confirm('A publicação some para todos e o autor é avisado. As outras denúncias dela são encerradas.', { title: 'Ocultar esta publicação?', confirmText: 'Ocultar', danger: true });
      if (!confirmed) return;
    }
    row.querySelectorAll('button').forEach((node) => { node.disabled = true; });
    try {
      await repository.resolveReport(row.dataset.reportId, hide);
      await reloadRoom();
      setReportsFeedback(hide ? 'Publicação ocultada.' : 'Denúncia ignorada.');
    } catch (error) {
      console.warn('[DokeCommunity] denúncia', error);
      setReportsFeedback(friendlyError(error));
      row.querySelectorAll('button').forEach((node) => { node.disabled = false; });
    }
  }, { signal });
  drawerRolesButton?.addEventListener('click', () => setRoomPane('roles'), { signal });

  roleNewForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = roleNewForm.elements.name.value.trim();
    if (name.length < 2) { setRolesFeedback('O nome do cargo precisa ter de 2 a 24 letras.'); roleNewForm.elements.name.focus(); return; }
    const submit = roleNewForm.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await repository.createRole(state.room.id, name, checkedPermissions(roleNewForm), checkedColor(roleNewForm));
      roleNewForm.reset();
      await reloadRoom();
      setRolesFeedback('Cargo criado.');
    } catch (error) {
      console.warn('[DokeCommunity] criar cargo', error);
      setRolesFeedback(friendlyError(error));
      submit.disabled = state.roles.length >= ROLES_MAX;
    }
  }, { signal });

  rolesList.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-role-save], [data-role-delete]');
    const row = button?.closest('[data-role-row]');
    const role = row && state.roles.find((item) => item.id === row.dataset.roleRow);
    if (!role) return;
    button.disabled = true;
    try {
      if (button.matches('[data-role-save]')) {
        const name = row.querySelector('[data-role-name]').value.trim();
        if (name.length < 2) { setRolesFeedback('O nome do cargo precisa ter de 2 a 24 letras.'); return; }
        await repository.updateRole(role.id, name, checkedPermissions(row), checkedColor(row));
        await reloadRoom();
        setRolesFeedback('Cargo salvo.');
      } else {
        const confirmed = await window.DokeDialog?.confirm('Quem tem este cargo continua na comunidade, só perde o cargo.', { title: `Excluir o cargo ${role.name}?`, confirmText: 'Excluir', danger: true });
        if (!confirmed) return;
        await repository.deleteRole(role.id);
        await reloadRoom();
        setRolesFeedback('Cargo excluído.');
      }
    } catch (error) {
      console.warn('[DokeCommunity] cargo', error);
      setRolesFeedback(friendlyError(error));
    } finally {
      button.disabled = false;
    }
  }, { signal });
  drawerChannelsButton?.addEventListener('click', () => setRoomPane('channels'), { signal });

  channelNewForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = channelNewForm.elements.name.value.trim();
    if (name.length < 2) { setChannelsFeedback('O nome do canal precisa ter de 2 a 30 letras.'); channelNewForm.elements.name.focus(); return; }
    const submit = channelNewForm.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await repository.createChannel(state.room.id, name, channelNewForm.elements.read_only.checked);
      channelNewForm.reset();
      await refreshChannels('Canal criado.');
    } catch (error) {
      console.warn('[DokeCommunity] criar canal', error);
      setChannelsFeedback(friendlyError(error));
      submit.disabled = state.channels.length >= CHANNELS_MAX;
    }
  }, { signal });

  channelsList.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-channel-save], [data-channel-delete]');
    const row = button?.closest('[data-channel-row]');
    if (!row) return;
    const channelId = row.dataset.channelRow;
    const channel = state.channels.find((item) => item.id === channelId);
    if (!channel) return;
    button.disabled = true;
    try {
      if (button.matches('[data-channel-save]')) {
        const name = row.querySelector('[data-channel-name]').value.trim();
        if (name.length < 2) { setChannelsFeedback('O nome do canal precisa ter de 2 a 30 letras.'); return; }
        await repository.updateChannel(channelId, name, channel.is_default ? false : row.querySelector('[data-channel-readonly]').checked);
        await refreshChannels('Canal salvo.');
      } else {
        const confirmed = await window.DokeDialog?.confirm('As publicações deste canal passam para o canal padrão. Nada se perde.', { title: `Excluir o canal ${channel.name}?`, confirmText: 'Excluir', danger: true });
        if (!confirmed) return;
        await repository.deleteChannel(channelId);
        await refreshChannels('Canal excluído.');
      }
    } catch (error) {
      console.warn('[DokeCommunity] canal', error);
      setChannelsFeedback(friendlyError(error));
    } finally {
      button.disabled = false;
    }
  }, { signal });
  find('[data-community-open-rules]')?.addEventListener('click', () => setRoomPane('rules'), { signal });

  rulesEditButton.addEventListener('click', () => {
    rulesEditor.innerHTML = (rulesRows.length ? rulesRows : [null]).map(ruleRowHtml).join('');
    showRulesForm(true);
    syncRulesEditor();
    rulesEditor.querySelector('[data-rule-title]')?.focus();
  }, { signal });
  roomNode('[data-community-rules-cancel]').addEventListener('click', () => showRulesForm(false), { signal });
  rulesAddButton.addEventListener('click', () => {
    if (rulesEditor.children.length >= RULES_MAX) return;
    rulesEditor.insertAdjacentHTML('beforeend', ruleRowHtml(null));
    syncRulesEditor();
    rulesEditor.lastElementChild.querySelector('[data-rule-title]').focus();
  }, { signal });
  rulesEditor.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    const row = button?.closest('[data-community-rule-row]');
    if (!row) return;
    if (button.matches('[data-rule-remove]')) row.remove();
    else if (button.matches('[data-rule-up]') && row.previousElementSibling) row.previousElementSibling.before(row);
    else if (button.matches('[data-rule-down]') && row.nextElementSibling) row.nextElementSibling.after(row);
    syncRulesEditor();
    if (!button.disabled && button.isConnected) button.focus();
  }, { signal });
  rulesEditor.addEventListener('input', () => setRulesFeedback(''), { signal });

  rulesForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const communityId = state.room?.id;
    if (!communityId || rulesSaveButton.disabled) return;
    // Linhas totalmente vazias são ignoradas; o resto precisa de título com 3 a 80 letras.
    const rules = [...rulesEditor.children].map((row) => ({
      title: row.querySelector('[data-rule-title]').value.trim(),
      body: row.querySelector('[data-rule-body]').value.trim()
    })).filter((rule) => rule.title || rule.body);
    if (rules.some((rule) => rule.title.length < 3)) {
      setRulesFeedback('Cada regra precisa de um título com pelo menos 3 letras.');
      return;
    }
    rulesSaveButton.disabled = true;
    try {
      await repository.saveRules(communityId, rules.map((rule) => ({ title: rule.title, body: rule.body || null })));
      showRulesForm(false);
      await loadRules();
      setRoomFeedback('Regras salvas.');
    } catch (error) {
      console.warn('[DokeCommunity] salvar regras', error);
      setRulesFeedback(friendlyError(error));
    } finally {
      rulesSaveButton.disabled = false;
    }
  }, { signal });

  find('[data-community-sidebar-back]')?.addEventListener('click', () => closeRoom(), { signal });
  find('[data-community-member-search-clear]')?.addEventListener('click', () => {
    const input = roomNode('[data-community-member-search]');
    input.value = '';
    input.dispatchEvent(new Event('input'));
    input.focus();
  }, { signal });
  find('[data-community-member-search]')?.addEventListener('input', () => {
    window.clearTimeout(memberSearchTimer);
    memberSearchTimer = window.setTimeout(searchMembers, 350);
  }, { signal });
  detailsToggle?.addEventListener('click', () => setDetails(detailsPanel.hidden), { signal });
  find('[data-community-room-details-close]')?.addEventListener('click', () => setDetails(false), { signal });
  roomView.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && detailsPanel && !detailsPanel.hidden) setDetails(false);
  }, { signal });

  // @menções: ao digitar @ num campo de publicação, edição ou comentário, sugere até cinco membros.
  const MENTION_FIELDS = '[data-community-post-form] textarea, .doke-chat-dialog__compose textarea, [data-community-comment-form] input';
  const mentionList = document.createElement('div');
  mentionList.className = 'community-room__mentions';
  mentionList.setAttribute('role', 'listbox');
  mentionList.setAttribute('aria-label', 'Mencionar membro');
  let mentionField = null;
  const closeMentions = () => { mentionList.remove(); mentionList.textContent = ''; mentionField = null; };
  const suggestMentions = (field) => {
    const typed = field.value.slice(0, field.selectionStart).match(/(?:^|[^a-z0-9._@])@([a-z0-9._]*)$/i);
    const start = typed ? typed[1].toLowerCase() : '';
    const found = typed ? state.members.filter((member) => member.username && member.user_id !== state.viewer
      && member.username.startsWith(start) && member.username !== start).slice(0, 5) : [];
    if (!found.length) { closeMentions(); return; }
    mentionField = field;
    mentionList.innerHTML = found.map((member, index) => `<button aria-selected="${index === 0}" class="community-room__mention-option doke-chip" data-community-mention="${escapeHtml(member.username)}" role="option" type="button">@${escapeHtml(member.username)}</button>`).join('');
    field.form.prepend(mentionList);
  };
  const pickMention = (handle) => {
    const field = mentionField;
    if (!field) return;
    const before = field.value.slice(0, field.selectionStart).replace(/@[a-z0-9._]*$/i, `@${handle} `);
    const after = field.value.slice(field.selectionStart).replace(/^ /, '');
    closeMentions();
    field.value = (before + after).slice(0, field.maxLength);
    field.focus();
    field.setSelectionRange(before.length, before.length);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const onMentionInput = (event) => {
    if (event.target.matches(MENTION_FIELDS)) suggestMentions(event.target);
  };
  // Na captura: com a lista aberta, Enter, Tab, setas e Esc são dela, não do formulário.
  const onMentionKey = (event) => {
    if (!mentionField || event.target !== mentionField) return;
    const options = [...mentionList.children];
    const current = options.findIndex((option) => option.getAttribute('aria-selected') === 'true');
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (step) {
      options.forEach((option, index) => option.setAttribute('aria-selected', String(index === (current + step + options.length) % options.length)));
    } else if (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)) {
      pickMention(options[current].dataset.communityMention);
    } else if (event.key === 'Escape') {
      closeMentions();
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };
  // A sala e a janela de editar (que fica fora dela) usam as mesmas sugestões.
  function bindMentions(root) {
    root.addEventListener('input', onMentionInput, { signal });
    root.addEventListener('keydown', onMentionKey, { capture: true, signal });
  }
  bindMentions(roomView);
  // O toque na sugestão não pode tirar o foco (e o teclado do celular) do campo.
  mentionList.addEventListener('pointerdown', (event) => event.preventDefault(), { signal });
  mentionList.addEventListener('click', (event) => {
    const option = event.target.closest('[data-community-mention]');
    if (option) pickMention(option.dataset.communityMention);
  }, { signal });
  roomView.addEventListener('focusout', (event) => {
    if (event.target === mentionField && !mentionList.contains(event.relatedTarget)) closeMentions();
  }, { signal });
  roomView.addEventListener('submit', closeMentions, { capture: true, signal });
  // O iPhone desloca a página para mostrar o campo e não a devolve quando o teclado fecha.
  roomView.addEventListener('focusout', () => {
    window.setTimeout(() => {
      if (window.matchMedia('(max-width: 760px)').matches && !document.activeElement?.matches('input, textarea')) window.scrollTo(0, 0);
    }, 60);
  }, { signal });

  const reloadRoom = async () => {
    if (!state.room) return;
    const data = await loadRoom(state.room.id);
    if (data) paintRoom(data);
  };

  const retryLoad = {
    posts: () => refreshPosts(),
    rules: () => loadRules(),
    reports: () => reloadRoom(),
    log: () => loadLog(),
    events: () => loadEvents(),
    roles: () => reloadRoom()
  };
  roomView.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-load-retry]');
    if (!button) return;
    button.disabled = true;
    try {
      await retryLoad[button.closest('[data-community-load]').dataset.communityLoad]();
    } catch (error) {
      console.warn('[DokeCommunity]', error);
      button.disabled = false;
    }
  }, { signal });
  roomNode('[data-community-room-back]').addEventListener('click', () => {
    if (!usesHome() || page.dataset.communityHome === 'true') { closeRoom(); return; }
    if (window.history.state?.fromHome) { window.history.back(); return; }
    const url = new URL(window.location.href);
    url.searchParams.delete('canal');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    setRoomHome(true);
  });
  roomNode('[data-community-room-join]').addEventListener('click', async (event) => {
    if (!requireViewer()) return;
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const communityId = state.room.id;
      await repository.joinOpen(communityId);
      await reloadRoom();
      welcomeOnEntry(communityId);
    } catch (error) {
      console.warn('[DokeCommunity]', error);
      // Banimento feito com a sala já aberta: recarregar mostra o aviso no lugar do botão.
      await reloadRoom().catch(() => {});
      if (!state.banned) setRoomFeedback('Não foi possível entrar nesta comunidade. Se ela for privada, use o código de convite.');
    } finally {
      button.disabled = false;
    }
  });
  roomView.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-community-room-preference]');
    if (!button || !state.room) return;
    const key = button.dataset.communityRoomPreference;
    const next = !(key === 'muted' ? state.room.is_muted : state.room.is_pinned);
    button.disabled = true;
    try {
      await repository.setPreference(state.room.id, { [key]: next });
      await reloadRoom();
      setRoomFeedback(key === 'muted'
        ? (next ? 'Comentários, respostas e menções daqui não geram mais avisos para você.' : 'Avisos reativados.')
        : (next ? 'Fixada no topo da sua lista.' : 'Desafixada.'));
    } catch (error) {
      console.warn('[DokeCommunity]', error);
      setRoomFeedback('Não foi possível salvar. Tente novamente.');
    } finally {
      button.disabled = false;
    }
  }, { signal });

  roomNode('[data-community-room-leave]').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const confirmed = await window.DokeDialog?.confirm(
      state.room.visibility === 'public' ? 'Você pode entrar de novo quando quiser.' : 'Para voltar, você vai precisar do código de convite de novo.',
      { title: 'Sair da comunidade?', confirmText: 'Sair', danger: true }
    );
    if (!confirmed) return;
    button.disabled = true;
    try {
      await repository.leave(state.room.id);
      closeRoom();
    } catch (error) {
      console.warn('[DokeCommunity]', error);
      setRoomFeedback('Não foi possível sair agora. Tente novamente.');
    } finally {
      button.disabled = false;
    }
  });
  roomNode('[data-community-room-code-rotate]').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const confirmed = await window.DokeDialog?.confirm('O código atual deixa de valer. Quem já entrou continua na comunidade.', { title: 'Gerar um novo código?', confirmText: 'Gerar novo' });
    if (!confirmed) return;
    button.disabled = true;
    try {
      await repository.rotateCode(state.room.id);
      await reloadRoom();
    } catch (error) {
      console.warn('[DokeCommunity]', error);
      setRoomFeedback(friendlyError(error));
    } finally {
      button.disabled = false;
    }
  });

  // Capa, ao criar e ao editar: a escolha só vale ao confirmar; Cancelar descarta. hasStored diz se há capa salva a remover.
  const coverField = (form, hasStored) => {
    const image = form?.querySelector('[data-community-cover-image]');
    const empty = form?.querySelector('[data-community-cover-empty]');
    const input = form?.querySelector('[data-community-cover-input]');
    const action = form?.querySelector('[data-community-cover-action]');
    const remove = form?.querySelector('[data-community-cover-remove]');
    let change = null;
    let preview = '';
    const paint = (url) => {
      image.hidden = !url;
      if (url) image.src = url; else image.removeAttribute('src');
      empty.hidden = Boolean(url);
      remove.hidden = !url;
      action.textContent = url ? 'Trocar imagem' : 'Escolher imagem';
    };
    const release = () => {
      if (preview) URL.revokeObjectURL(preview);
      preview = '';
    };
    const reset = (url = '') => {
      release();
      change = null;
      if (image) paint(url);
    };
    input?.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return;
      const problem = repository.coverProblem(file);
      input.value = '';
      if (problem) {
        setFeedback(form, problem, 'error');
        return;
      }
      setFeedback(form, '');
      release();
      preview = URL.createObjectURL(file);
      change = { file };
      paint(preview);
    });
    remove?.addEventListener('click', () => {
      release();
      input.value = '';
      change = hasStored() ? { remove: true } : null;
      paint('');
    });
    return { reset, release, change: () => change };
  };
  const createCover = coverField(createForm, () => false);
  const editCover = coverField(editForm, () => Boolean(state.room?.cover_path));
  createView?.addEventListener('close', () => createCover.reset());

  // O campo só aparece depois de lida a mensagem atual: sem ela, salvar apagaria a que existe.
  const welcomeField = editForm?.querySelector('[data-community-welcome-field]');
  let storedWelcome = null;
  async function loadWelcome() {
    const communityId = state.room?.id;
    storedWelcome = null;
    welcomeField.hidden = true;
    editForm.elements.communityWelcome.value = '';
    if (!communityId || state.room.my_role !== 'owner') return;
    const message = await repository.welcome(communityId).catch(() => null);
    if (message === null || state.room?.id !== communityId) return;
    storedWelcome = message;
    editForm.elements.communityWelcome.value = message;
    welcomeField.hidden = false;
  }

  roomNode('[data-community-room-edit]').addEventListener('click', (event) => {
    openDialog(editModal, event.currentTarget);
    editForm.elements.communityName.value = state.room.name;
    editForm.elements.communityDescription.value = state.room.description || '';
    editForm.elements.communityCategory.value = state.room.category;
    editForm.elements.communityCategory.dispatchEvent(new Event('change', { bubbles: true }));
    editForm.elements.communityServiceCategory.value = state.room.service_category || '';
    editForm.elements.communityServiceCategory.dispatchEvent(new Event('change', { bubbles: true }));
    editCover.reset(state.room.cover_url || '');
    loadWelcome();
  });
  editModal?.addEventListener('close', editCover.release);
  editForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    const nameField = editForm.elements.communityName;
    if (nameField.value.trim().length < 3) {
      nameField.setAttribute('aria-invalid', 'true');
      setFeedback(editForm, 'O nome precisa ter pelo menos 3 caracteres.', 'error');
      nameField.focus();
      return;
    }
    submitting(editForm, 'Salvando…', async () => {
      await repository.update(state.room.id, {
        name: nameField.value.trim(),
        description: editForm.elements.communityDescription.value,
        category: editForm.elements.communityCategory.value
      });
      const service = editForm.elements.communityServiceCategory.value;
      if (service !== (state.room.service_category || '')) await repository.setServiceCategory(state.room.id, service);
      const welcome = editForm.elements.communityWelcome.value.trim();
      if (storedWelcome !== null && welcome !== storedWelcome) await repository.saveWelcome(state.room.id, welcome);
      const coverChange = editCover.change();
      if (coverChange) {
        try {
          await repository.setCover(state.room.id, coverChange.remove ? null : coverChange.file);
        } catch (error) {
          // O texto já foi salvo: mostra o que mudou e deixa a pessoa tentar a capa de novo.
          await reloadRoom();
          await refreshListing();
          throw error;
        }
      }
      editModal.close();
      await reloadRoom();
      await refreshListing();
    });
  });
  roomNode('[data-community-room-delete]').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const confirmed = await window.DokeDialog?.confirm('A comunidade, as publicações e a lista de membros somem para todos e não dá para desfazer.', { title: 'Excluir comunidade?', confirmText: 'Excluir', danger: true });
    if (!confirmed) return;
    button.disabled = true;
    try {
      // O banco não apaga arquivos do Storage: tirar a capa antes remove o arquivo e evita deixá-lo órfão.
      if (state.room.cover_url) await repository.setCover(state.room.id, null).catch((error) => console.warn('[DokeCommunity] Cover cleanup failed.', error));
      await repository.remove(state.room.id);
      closeRoom();
      await refreshListing();
    } catch (error) {
      console.warn('[DokeCommunity]', error);
      setRoomFeedback(friendlyError(error));
    } finally {
      button.disabled = false;
    }
  });

  let managed = null;
  const roleChecks = (userId) => {
    const mine = new Set((state.memberRoles.get(userId) || []).map((row) => row.role_id));
    return state.roles.map((role) => `
      <label class="community-roles__check"${roleStyle(role.color)}><input class="doke-checkbox" data-person-role="${escapeHtml(role.id)}" type="checkbox" ${mine.has(role.id) ? 'checked' : ''}><span class="community-roles__dot"></span><span>${escapeHtml(role.name)}</span></label>`).join('');
  };
  roomNode('[data-community-room-members]').addEventListener('click', (event) => {
    const button = event.target.closest('[data-community-manage]');
    if (!button || !manageModal) return;
    managed = state.shownMembers.find((row) => row.user_id === button.dataset.communityUser);
    if (!managed) return;
    manageModal.querySelector('[data-community-manage-title]').textContent = personName(managed);
    const roleButton = manageModal.querySelector('[data-community-manage-role]');
    roleButton.hidden = state.room.my_role !== 'owner';
    manageModal.querySelector('[data-community-manage-owner]').hidden = state.room.my_role !== 'owner';
    roleButton.textContent = managed.role === 'moderator' ? 'Tirar de moderador' : 'Tornar moderador';
    const cargoField = manageModal.querySelector('[data-community-manage-cargo-field]');
    const cargoList = manageModal.querySelector('[data-community-manage-cargo]');
    cargoField.hidden = !(state.room.my_role === 'owner' && managed.role === 'member' && state.roles.length);
    if (!cargoField.hidden) {
      cargoList.innerHTML = roleChecks(managed.user_id);
    }
    manageModal.querySelector('[data-community-manage-remove]').hidden = !(can('manage_members') || state.room.my_role === 'owner');
    manageModal.querySelector('[data-community-manage-ban]').hidden = !(can('manage_members') || state.room.my_role === 'owner');
    openDialog(manageModal, button);
  });
  const runManage = async (action) => {
    if (!managed) return;
    const target = managed;
    manageModal.querySelectorAll('button').forEach((node) => { node.disabled = true; });
    try {
      await action(target);
      manageModal.close();
      await reloadRoom();
    } catch (error) {
      console.warn('[DokeCommunity]', error);
      setFeedback(manageModal.querySelector('form'), friendlyError(error), 'error');
    } finally {
      manageModal.querySelectorAll('button').forEach((node) => { node.disabled = false; });
    }
  };
  manageModal?.querySelector('[data-community-manage-cargo]').addEventListener('change', (event) => {
    const box = event.target.closest('[data-person-role]');
    if (box) runManage((row) => repository.assignRole(state.room.id, row.user_id, box.dataset.personRole, !box.checked));
  });
  manageModal?.querySelector('[data-community-manage-role]').addEventListener('click', () => runManage((row) => repository.setRole(state.room.id, row.user_id, row.role === 'moderator' ? 'member' : 'moderator')));
  manageModal?.querySelector('[data-community-manage-owner]').addEventListener('click', async () => {
    const target = managed;
    if (!target) return;
    manageModal.close();
    const confirmed = await window.DokeDialog?.confirm(`${personName(target)} vira a pessoa responsável e você passa a ser moderador. Só ela poderá desfazer.`, { title: 'Transferir a comunidade?', confirmText: 'Transferir', danger: true });
    if (!confirmed) return;
    try {
      await repository.transfer(state.room.id, target.user_id);
      await reloadRoom();
      await refreshListing();
    } catch (error) {
      console.warn('[DokeCommunity]', error);
      setRoomFeedback(friendlyError(error));
    }
  });
  manageModal?.querySelector('[data-community-manage-remove]').addEventListener('click', () => runManage((row) => repository.removeMember(state.room.id, row.user_id, false)));
  manageModal?.querySelector('[data-community-manage-ban]').addEventListener('click', () => runManage((row) => repository.removeMember(state.room.id, row.user_id, true)));
  roomNode('[data-community-room-bans-list]').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-community-unban]');
    if (!button) return;
    button.disabled = true;
    try {
      await repository.unban(state.room.id, button.closest('[data-community-ban-user]').dataset.communityBanUser);
      await reloadRoom();
    } catch (error) {
      console.warn('[DokeCommunity]', error);
      setRoomFeedback(friendlyError(error));
      button.disabled = false;
    }
  });
  roomNode('[data-community-room-code-copy]').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const code = roomNode('[data-community-room-code]').textContent;
    try {
      await navigator.clipboard.writeText(code);
      button.textContent = 'Copiado';
      window.setTimeout(() => { button.textContent = 'Copiar'; }, 1600);
    } catch (error) {
      setRoomFeedback('Não foi possível copiar. Selecione o código e copie.');
    }
  });

  // Link de convite: o código vai depois do "#", que não é enviado ao servidor nem fica em registro de acesso.
  roomNode('[data-community-room-link-copy]').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const code = roomNode('[data-community-room-code]').textContent.trim();
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}#convite=${encodeURIComponent(code)}`);
      button.textContent = 'Link copiado';
      window.setTimeout(() => { button.textContent = 'Copiar link'; }, 1600);
    } catch (error) {
      setRoomFeedback('Não foi possível copiar. Envie o código para a pessoa.');
    }
  }, { signal });

  // Como no Mensagens, a imagem vai sozinha; sem imagem, ou com enquete, precisa de texto.
  const canPublish = (body) => Boolean(body) || Boolean(draftImage && pollDraft.hidden);
  // O campo começa com uma linha, cresce ao escrever e só então libera Publicar.
  const syncComposer = () => {
    const field = postForm.elements.body;
    field.style.blockSize = 'auto';
    field.style.blockSize = `${field.scrollHeight}px`;
    const incomplete = !pollDraft.hidden && pollValues().length < 2;
    // No celular, com o campo vazio, o botão de publicar é o microfone, como nas mensagens.
    const micMode = phone.matches && !field.value.trim() && !draftImage && pollDraft.hidden && audioDraft.hidden;
    postForm.toggleAttribute('data-mic', micMode);
    const send = postForm.querySelector('[type="submit"]');
    send.disabled = !micMode && (!canPublish(field.value.trim()) || incomplete);
    send.setAttribute('aria-label', micMode ? 'Gravar áudio' : 'Publicar');
    send.title = micMode ? 'Gravar áudio' : 'Publicar';
    draftHint.textContent = draftImage ? `${draftImage.type === 'application/pdf' ? 'PDF' : draftImage.type.startsWith('audio/') ? 'Áudio' : 'Imagem'} • ${Math.max(1, Math.round(draftImage.size / 1024))} KB` : '';
  };

  // Enquete em montagem: o texto da publicação é a pergunta.
  const pollDraft = postForm.querySelector('[data-community-poll-draft]');
  const pollInputs = [...pollDraft.querySelectorAll('[data-community-poll-input]')];
  const pollAdd = pollDraft.querySelector('[data-community-poll-add]');
  const pollToggle = postForm.querySelector('[data-community-poll-toggle]');
  const pollValues = () => pollInputs.map((input) => input.value.trim()).filter(Boolean);
  const setPollDraft = (open) => {
    pollDraft.hidden = !open;
    pollToggle.setAttribute('aria-pressed', open ? 'true' : 'false');
    pollInputs.forEach((input, index) => { input.value = ''; input.hidden = index > 1; });
    pollAdd.hidden = false;
    postForm.elements.body.placeholder = open ? 'Pergunta' : 'Publicação';
    syncComposer();
  };
  pollToggle.addEventListener('click', () => {
    if (pollDraft.hidden && draftImage && !draftImage.type.startsWith('image/')) setDraftImage(null);
    setPollDraft(pollDraft.hidden);
    if (!pollDraft.hidden) postForm.elements.body.focus();
  }, { signal });
  pollDraft.querySelector('[data-community-poll-remove]').addEventListener('click', () => setPollDraft(false), { signal });
  pollAdd.addEventListener('click', () => {
    const next = pollInputs.find((input) => input.hidden);
    if (!next) return;
    next.hidden = false;
    next.focus();
    pollAdd.hidden = pollInputs.every((input) => !input.hidden);
  }, { signal });
  pollDraft.addEventListener('input', () => syncComposer(), { signal });

  // Imagem escolhida e ainda não publicada.
  const imageInput = postForm.querySelector('[data-community-post-image]');
  const draft = postForm.querySelector('[data-community-post-draft]');
  const draftPreview = draft.querySelector('[data-community-post-preview]');
  roomNode('[data-community-post-reply-cancel]').addEventListener('click', () => { setReply(null); postForm.elements.body.focus(); }, { signal });
  const draftHint = draft.querySelector('[data-community-post-draft-hint]');
  let draftImage = null;
  const setDraftImage = (file) => {
    if (draftImage) URL.revokeObjectURL(draftPreview.src);
    draftImage = file || null;
    imageInput.value = '';
    draft.hidden = !draftImage;
    draft.querySelector('[data-community-post-draft-name]').textContent = draftImage?.name || '';
    const picture = !!draftImage && draftImage.type.startsWith('image/');
    draftPreview.hidden = !picture;
    if (picture) draftPreview.src = URL.createObjectURL(draftImage);
    else draftPreview.removeAttribute('src');
    // PDF e áudio não vão junto com enquete.
    if (draftImage && !picture) setPollDraft(false);
    syncComposer();
  };
  imageInput.addEventListener('change', () => {
    const file = imageInput.files?.[0];
    if (!file) return;
    const problem = file.type.startsWith('image/') ? repository.coverProblem(file) : repository.fileProblem(file);
    if (problem) { imageInput.value = ''; setRoomFeedback(problem); return; }
    setRoomFeedback('');
    setDraftImage(file);
    postForm.elements.body.focus();
  }, { signal });
  draft.querySelector('[data-community-post-draft-remove]').addEventListener('click', () => setDraftImage(null), { signal });
  postForm.elements.body.addEventListener('input', () => { syncComposer(); if (!recording) sendTyping(Boolean(postForm.elements.body.value.trim())); });
  postForm.elements.body.addEventListener('blur', () => { if (!recording) sendTyping(false); }, { signal });
  postForm.querySelector('[data-community-post-emoji]').addEventListener('click', () => {
    const field = postForm.elements.body;
    field.value = `${field.value} 🙂`;
    syncComposer();
    field.focus();
  }, { signal });
  // Gravação como no Mensagens: até 5 minutos; "Concluir" deixa o áudio pronto para publicar.
  const AUDIO_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  const audioDraft = roomNode('[data-community-post-audio-draft]');
  const audioButton = roomNode('[data-community-post-audio]');
  let recording = null;
  postForm.querySelector('[type="submit"]').addEventListener('click', (event) => {
    if (!postForm.hasAttribute('data-mic')) return;
    event.preventDefault();
    audioButton.click();
  }, { signal });
  phone.addEventListener('change', () => syncComposer(), { signal });
  const stopRecording = (keep) => {
    const current = recording;
    if (!current) return;
    recording = null;
    window.clearInterval(current.timer);
    current.recorder.addEventListener('stop', () => {
      current.stream.getTracks().forEach((track) => track.stop());
      const type = String(current.recorder.mimeType || 'audio/webm').split(';')[0];
      if (keep && current.chunks.length) setDraftImage(new File(current.chunks, `audio.${{ 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' }[type] || 'webm'}`, { type }));
    }, { once: true });
    if (current.recorder.state !== 'inactive') current.recorder.stop();
    audioDraft.hidden = true;
    audioButton.setAttribute('aria-pressed', 'false');
    sendTyping(false);
    syncComposer();
  };
  let askingMicrophone = false;
  audioButton.addEventListener('click', async () => {
    if (recording) { stopRecording(true); return; }
    if (askingMicrophone) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { setRoomFeedback('Este navegador não permite gravar áudio.'); return; }
    askingMicrophone = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = AUDIO_TYPES.find((type) => window.MediaRecorder.isTypeSupported?.(type)) || '';
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const current = { stream, recorder, chunks: [], seconds: 0 };
      recorder.addEventListener('dataavailable', (event) => { if (event.data?.size) current.chunks.push(event.data); });
      recorder.start();
      recording = current;
      setDraftImage(null);
      audioDraft.hidden = false;
      audioButton.setAttribute('aria-pressed', 'true');
      const time = audioDraft.querySelector('[data-community-post-audio-time]');
      time.textContent = '00:00';
      syncComposer();
      sendTyping(true, 'audio');
      current.timer = window.setInterval(() => {
        current.seconds += 1;
        if (current.seconds % 2 === 0) sendTyping(true, 'audio');
        time.textContent = window.DokeChatAudio?.formatClock(current.seconds) || String(current.seconds);
        if (current.seconds >= 300) stopRecording(true);
      }, 1000);
    } catch (error) {
      console.warn('[DokeCommunity]', error);
      setRoomFeedback('Não foi possível usar o microfone. Permita o acesso e tente de novo.');
    } finally {
      askingMicrophone = false;
    }
  }, { signal });
  audioDraft.querySelector('[data-community-post-audio-done]').addEventListener('click', () => stopRecording(true), { signal });
  audioDraft.querySelector('[data-community-post-audio-cancel]').addEventListener('click', () => stopRecording(false), { signal });
  signal.addEventListener('abort', () => stopRecording(false));
  roomNode('[data-community-room-posts]').addEventListener('click', (event) => {
    const play = event.target.closest('[data-audio-play]');
    if (play) window.DokeChatAudio?.toggle(play, { onBlocked: () => setRoomFeedback('Não foi possível tocar o áudio.') });
    const speed = event.target.closest('[data-audio-speed]');
    if (speed) window.DokeChatAudio?.cycleSpeed(speed);
  }, { signal });

  postForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const field = postForm.elements.body;
    const body = field.value.trim();
    if (!canPublish(body)) { field.focus(); return; }
    const poll = pollDraft.hidden ? null : pollValues();
    if (poll && poll.length < 2) return;
    const submit = postForm.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await repository.publish(state.room.id, body, state.channelId, draftImage, poll, state.reply?.scope === replyScope() ? state.reply.id : null);
      field.value = '';
      setReply(null);
      setPollDraft(false);
      setDraftImage(null);
      closePostSearch(); // a publicação nova não pode ficar escondida pelo filtro
      await reloadRoom();
    } catch (error) {
      console.warn('[DokeCommunity]', error);
      setRoomFeedback(/CHANNEL|INVALID_POLL|BLOCKED_/.test(`${error?.message} ${error?.code}`) ? friendlyError(error) : 'Não foi possível publicar. Tente novamente.');
    } finally {
      syncComposer();
    }
  });
  roomNode('[data-community-room-posts]').addEventListener('click', async (event) => {
    const post = event.target.closest('[data-community-post-id]');
    if (!post) return;
    const postId = post.dataset.communityPostId;
    const option = event.target.closest('[data-poll-option]');
    if (option) {
      const row = state.posts.find((item) => item.id === postId);
      if (!row) return;
      const chosen = Number(option.dataset.pollOption);
      const next = row.my_vote === chosen ? null : chosen; // tocar de novo retira o voto
      const poll = post.querySelector('[data-community-poll]');
      poll.querySelectorAll('button').forEach((button) => { button.disabled = true; });
      try {
        await repository.vote(postId, next);
        if (row.my_vote !== null && row.my_vote !== undefined) row.poll_votes[row.my_vote] -= 1;
        if (next !== null) row.poll_votes[next] += 1;
        row.my_vote = next;
        const editButton = post.querySelector('[data-community-post-edit]');
        if (editButton) editButton.hidden = row.poll_votes.some(Boolean);
      } catch (error) {
        console.warn('[DokeCommunity]', error);
        setRoomFeedback(friendlyError(error));
      }
      poll.outerHTML = pollHtml(row, state.room);
      post.querySelector(`[data-poll-option="${chosen}"]`)?.focus();
      return;
    }
    const pin = event.target.closest('[data-community-post-pin]');
    if (pin) {
      pin.disabled = true;
      try {
        await repository.pinPost(postId, post.dataset.pinned !== 'true');
        await reloadRoom();
      } catch (error) {
        console.warn('[DokeCommunity]', error);
        setRoomFeedback(friendlyError(error));
        pin.disabled = false;
      }
      return;
    }
    const reaction = event.target.closest('[data-community-reaction]');
    if (reaction) {
      await react(post, reaction.dataset.communityReaction);
      return;
    }
    if (event.target.closest('[data-community-post-reply]')) {
      setReply(state.posts.find((item) => item.id === postId));
      postForm.elements.body.focus();
      return;
    }
    const quote = event.target.closest('[data-community-quote]');
    if (quote) {
      const original = roomNode(`[data-community-post-id="${quote.dataset.communityQuote}"]`);
      if (original) original.scrollIntoView({ block: 'center', behavior: 'smooth' });
      else setRoomFeedback('A publicação respondida é mais antiga. Carregue as anteriores para vê-la.');
      return;
    }
    if (event.target.closest('[data-community-post-comments]')) {
      const box = post.querySelector('[data-community-comments]');
      if (!box.hidden) { box.hidden = true; state.openComments.delete(postId); return; }
      state.openComments.add(postId);
      await loadComments(postId);
      return;
    }
    const removeComment = event.target.closest('[data-community-comment-remove]');
    if (removeComment) {
      const comment = removeComment.closest('[data-community-comment-id]');
      const hasReplies = !comment.closest('.community-room__replies') && !!comment.parentElement.querySelector('.community-room__replies');
      if (hasReplies && !(await window.DokeDialog?.confirm('As respostas deste comentário são apagadas junto.', { title: 'Apagar comentário?', confirmText: 'Apagar', danger: true }))) return;
      removeComment.disabled = true;
      try {
        await repository.removeComment(removeComment.closest('[data-community-comment-id]').dataset.communityCommentId);
        await loadComments(postId);
      } catch (error) {
        console.warn('[DokeCommunity]', error);
        setRoomFeedback(friendlyError(error));
        removeComment.disabled = false;
      }
    }
  });
  // Ações da publicação no mesmo menu das mensagens: botão direito, seta ou toque longo.
  // O menu aciona os botões da própria publicação, então permissão e comportamento ficam num lugar só.
  const react = async (post, emoji) => {
    const row = state.posts.find((item) => item.id === post.dataset.communityPostId);
    if (!row) return;
    const next = row.my_reaction === emoji ? null : emoji;
    try {
      await repository.react(row.id, next);
      const counts = { ...row.reactions };
      if (row.my_reaction) counts[row.my_reaction] -= 1;
      if (next) counts[next] = (counts[next] || 0) + 1;
      row.reactions = counts;
      row.my_reaction = next;
      row.like_count = Object.values(counts).reduce((sum, total) => sum + total, 0);
      post.querySelector('[data-community-reactions]')?.replaceChildren();
      post.querySelector('[data-community-reactions]')?.insertAdjacentHTML('beforeend', reactionsHtml(row, true));
    } catch (error) {
      console.warn('[DokeCommunity]', error);
      setRoomFeedback(friendlyError(error));
    }
  };

  const POST_ACTIONS = [
    { id: 'reply', label: 'Responder', button: 'reply' },
    { id: 'comment', label: 'Comentar', button: 'comments', icon: 'thread' },
    { id: 'download', label: 'Baixar imagem', button: 'download' },
    { id: 'edit', label: 'Editar', button: 'edit' },
    { id: 'pin', label: 'Fixar', button: 'pin' },
    { id: 'report', label: 'Denunciar', button: 'report' },
    { id: 'remove', label: 'Apagar', button: 'remove' }
  ];
  const postButton = (post, id) => post.querySelector(`[data-community-post-${POST_ACTIONS.find((action) => action.id === id).button}]`);
  // Curtir, Comentar e Baixar ficam escondidos no balão, mas continuam valendo no menu.
  const postCan = (post, id) => {
    // Só responde quem pode publicar aqui.
    if (id === 'reply' && postForm.hidden) return false;
    const button = postButton(post, id);
    return !!button && !button.disabled && (['reply', 'comment', 'download'].includes(id) || !button.hidden);
  };
  const postMenu = window.DokeChatMenu?.create({
    id: 'community-post',
    actions: POST_ACTIONS,
    reactions: REACTIONS,
    onReaction: (emoji, { post }) => react(post, emoji),
    describe: ({ post }) => ({
      noReactions: !state.room?.is_member,
      hidden: POST_ACTIONS.filter((action) => !postCan(post, action.id)).map((action) => action.id),
      labels: {
        pin: post.dataset.pinned === 'true' ? 'Desafixar' : 'Fixar'
      }
    }),
    onAction: (id, { post }) => postButton(post, id)?.click()
  });
  postMenu?.attach({
    root: roomNode('[data-community-room-posts]'),
    bubbleSelector: '.community-room__bubble',
    triggerSelector: '[data-chat-menu-trigger]',
    ignore: 'input, textarea, a, [data-community-comments]',
    getContext: (bubble) => {
      const post = bubble.closest('[data-community-post-id]');
      return POST_ACTIONS.some((action) => postCan(post, action.id)) ? { key: post.dataset.communityPostId, post } : null;
    }
  });
  signal.addEventListener('abort', () => postMenu?.destroy());

  // Responder abre um campo só, embaixo da conversa; clicar de novo ou Esc fecha.
  const closeReplyForm = (form) => {
    const trigger = form.closest('.community-room__thread')?.querySelector(`[data-community-comment-id="${form.dataset.parentId}"] [data-community-comment-reply]`);
    form.remove();
    trigger?.focus();
  };
  roomNode('[data-community-room-posts]').addEventListener('click', (event) => {
    const reply = event.target.closest('[data-community-comment-reply]');
    if (!reply) return;
    const comment = reply.closest('[data-community-comment-id]');
    const commentId = comment.dataset.communityCommentId;
    const open = reply.closest('[data-community-comments]').querySelector('form[data-parent-id]');
    const same = open?.dataset.parentId === commentId;
    open?.remove();
    if (same) return;
    comment.closest('.community-room__thread').insertAdjacentHTML('beforeend',
      commentFormHtml(`reply-${commentId}`, `Responder a ${comment.querySelector('strong').textContent}`, commentId));
    comment.closest('.community-room__thread').querySelector('form[data-parent-id] input').focus();
  }, { signal });
  roomNode('[data-community-room-posts]').addEventListener('keydown', (event) => {
    const form = event.target.closest('form[data-parent-id]');
    if (!form || event.key !== 'Escape') return;
    event.stopPropagation();
    closeReplyForm(form);
  }, { signal });

  // Editar na mesma janela do Mensagens. As @menções valem dentro dela também.
  roomNode('[data-community-room-posts]').addEventListener('click', async (event) => {
    const post = event.target.closest('[data-community-post-id]');
    if (!post || !event.target.closest('[data-community-post-edit]')) return;
    const row = state.posts.find((item) => item.id === post.dataset.communityPostId);
    if (!row) return;
    await window.DokeChatDialog.editMessage({
      value: row.body,
      time: new Date(row.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      submit: async (body) => {
        await repository.editPost(row.id, body);
        row.body = body;
        row.edited_at = new Date().toISOString();
        paintPosts(state.posts, state.room, { more: !roomNode('[data-community-room-posts-more]').hidden });
        return true;
      },
      errorText: friendlyError,
      onMount: (dialog) => {
        bindMentions(dialog);
        signal.addEventListener('abort', () => dialog.remove(), { once: true });
      }
    });
    closeMentions();
  }, { signal });

  roomNode('[data-community-room-posts]').addEventListener('submit', async (event) => {
    const form = event.target.closest('[data-community-comment-form]');
    if (!form) return;
    event.preventDefault();
    const body = form.elements.body.value.trim();
    if (!body) return;
    const postId = form.closest('[data-community-post-id]').dataset.communityPostId;
    form.querySelector('[type="submit"]').disabled = true;
    try {
      await repository.addComment(postId, body, form.dataset.parentId || null);
      await loadComments(postId);
    } catch (error) {
      console.warn('[DokeCommunity]', error);
      setRoomFeedback(friendlyError(error));
      form.querySelector('[type="submit"]').disabled = false;
    }
  });

  let reportedPost = null;
  reportForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    const reason = reportForm.elements.reason.value.trim();
    if (reason.length < 5) {
      reportForm.elements.reason.setAttribute('aria-invalid', 'true');
      setFeedback(reportForm, 'Conte o motivo em pelo menos 5 letras.', 'error');
      return;
    }
    submitting(reportForm, 'Enviando…', async () => {
      await repository.reportPost(reportedPost, reason);
      reportModal.close();
      setRoomFeedback('Denúncia enviada. Obrigado por avisar.');
    });
  });
  roomNode('[data-community-room-posts]').addEventListener('click', async (event) => {
    const reportButton = event.target.closest('[data-community-post-report]');
    if (reportButton && reportModal) {
      reportedPost = reportButton.closest('[data-community-post-id]').dataset.communityPostId;
      openDialog(reportModal, reportButton);
      return;
    }
    const button = event.target.closest('[data-community-post-remove]');
    if (!button) return;
    const post = button.closest('[data-community-post-id]');
    const confirmed = await window.DokeDialog?.confirm('A publicação some para todos e não dá para desfazer.', { title: 'Apagar publicação?', confirmText: 'Apagar', danger: true });
    if (!confirmed) return;
    try {
      const removed = state.posts.find((row) => row.id === post.dataset.communityPostId);
      await repository.removePost(post.dataset.communityPostId, removed?.image_path, removed?.file_path);
      await reloadRoom();
    } catch (error) {
      console.warn('[DokeCommunity]', error);
      setRoomFeedback('Não foi possível apagar a publicação.');
    }
  });

  /* ---------- cartões da lista ---------- */
  page.addEventListener('click', async (event) => {
    const card = event.target.closest('[data-community-card]');
    if (!card || !page.contains(card)) return;
    const id = card.dataset.communityId;
    const join = event.target.closest('[data-community-public-join]');
    if (join) {
      if (!requireViewer()) return;
      join.disabled = true;
      try {
        await repository.joinOpen(id);
        await refreshListing();
        await openRoom(id);
        welcomeOnEntry(id);
      } catch (error) {
        console.warn('[DokeCommunity]', error);
        toast('Não foi possível entrar agora. Tente novamente.');
        join.disabled = false;
      }
      return;
    }
    if (event.target.closest('[data-community-open]')) openRoom(id);
  });

  retryButton?.addEventListener('click', loadListing);
  window.addEventListener('hashchange', () => { if (isCurrent()) openInvite(); }, { signal });
  document.addEventListener('doke:auth-session-change', () => {
    repository.viewerId().then((viewer) => {
      // O evento dispara várias vezes por carga; só recarrega quando a pessoa logada mudou de fato.
      if (viewer === state.viewer) return;
      state.viewer = viewer;
      refreshListing();
      // Sessão que chega depois do carregamento: se o endereço aponta para uma sala que não abriu, abre agora.
      if (viewer && page.dataset.communityHydrated === 'true' && roomView.hidden && new URLSearchParams(window.location.search).has('c')) openRoomFromUrl();
    });
  }, { signal });
  loadListing();
  openInvite();
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', window.DokeInitCommunity, { once: true });
} else {
  window.DokeInitCommunity();
}
