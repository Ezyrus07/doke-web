(function () {
  'use strict';

  let activeController = null;
  let activeInitialization = null;
  let activeInitializationRoot = null;
  let activeReadyRoot = null;

  window.DokeInitSettings = function DokeInitSettings() {
    const settingsRoot = document.querySelector('.settings-shell, [data-settings-page], .settings-layout');
    if (!settingsRoot) return Promise.resolve(null);
    if (activeReadyRoot === settingsRoot) return Promise.resolve(true);
    if (activeInitializationRoot === settingsRoot && activeInitialization) return activeInitialization;

    activeInitializationRoot = settingsRoot;
    activeController?.abort();
    const controller = new AbortController();
    activeController = controller;
    const { signal } = controller;
  const pageBody = document.body;
  const sidebarItems = Array.from(document.querySelectorAll('.settings-sidebar__item'));
  const panels = Array.from(document.querySelectorAll('.settings-panel'));
  const professionalOnlyItems = Array.from(document.querySelectorAll('[data-settings-professional-only]'));
  const clientOnlyItems = Array.from(document.querySelectorAll('[data-settings-client-only]'));
  const professionalPanels = Array.from(document.querySelectorAll('[data-settings-professional-panel]'));
  const sectionBlocks = Array.from(document.querySelectorAll('.settings-sidebar__section'));
  const searchInputs = Array.from(document.querySelectorAll('[data-settings-search-input]'));
  const sidebarSearchForms = Array.from(document.querySelectorAll('[data-settings-search-form]'));
  const searchClearButtons = Array.from(document.querySelectorAll('[data-settings-search-clear]'));
  const mobileSearchToggle = document.querySelector('[data-settings-mobile-search-toggle]');
  const mobileSearchClose = document.querySelector('[data-settings-mobile-search-close]');
  const mobileSearchForm = document.querySelector('.settings-mobile-header__search');
  const mobileSearchInput = document.querySelector('.settings-mobile-header__search-input');
  const mobileBackButton = document.querySelector('[data-settings-mobile-back]');
  const securitySessionSummary = document.querySelector('[data-settings-session-summary]');
  const securitySessionMeta = document.querySelector('[data-settings-session-meta]');
  const securitySignOutButtons = Array.from(document.querySelectorAll('[data-settings-sign-out]'));
  const supportDraftSummary = document.querySelector('[data-settings-support-draft-summary]');
  const profileForm = document.querySelector('[data-settings-profile-form]');
  const profileFields = Array.from(document.querySelectorAll('[data-profile-field]'));
  const profileSaveButton = document.querySelector('[data-settings-save-profile]');
  const profileError = document.querySelector('[data-settings-profile-error]');
  const profileInitials = document.querySelector('[data-settings-profile-initials]');
  const profileAvatar = document.querySelector('[data-settings-profile-avatar]');
  const profileCover = document.querySelector('[data-settings-profile-cover]');
  const profileCoverFallback = document.querySelector('[data-settings-profile-cover-fallback]');
  const profileMediaInputs = Array.from(document.querySelectorAll('[data-settings-profile-media]'));
  const profileMediaFeedback = document.querySelector('[data-settings-media-feedback]');
  let persistedProfile = null;


  const DEFAULT_SETTINGS = Object.freeze({
    account: Object.freeze({ fullName: '', displayName: '', document: '', phone: '', email: '' }),
    professional: Object.freeze({
      professionalName: '',
      professionalType: '',
      professionalDescription: '',
      mainCategory: '',
      experience: '',
      baseCity: '',
      serviceRadius: '',
      neighborhoods: '',
      receiveOrders: true,
      urgentAvailability: false
    }),
    payments: Object.freeze({
      preferredMethod: 'Cartão principal',
      pixKey: '',
      payoutSchedule: 'Após conclusão do pedido',
      receiptDisplayName: '',
      autoReceipts: true,
      preferPix: false
    }),
    availability: Object.freeze({
      responseTime: 'Até 2 horas úteis',
      serviceDays: 'Segunda a sexta',
      serviceStart: '08:00',
      serviceEnd: '18:00',
      availabilityNote: '',
      channelChat: true,
      channelOrders: true,
      channelUpdates: true
    }),
    support: Object.freeze({
      preferredChannel: 'Chat Kontrat',
      topic: 'Pedido ou orçamento',
      contactEmail: '',
      message: '',
      attachDiagnostics: true,
      allowWhatsApp: false
    }),
    notifications: Object.freeze({
      messages: true,
      orders: true,
      budgets: true,
      payments: true,
      community: false
    }),
    security: Object.freeze({
      twoFactor: false,
      loginAlerts: true
    }),
    privacy: Object.freeze({
      publicProfile: true,
      showPhone: false,
      searchable: true
    })
  });

  const cloneSettings = (value) => JSON.parse(JSON.stringify(value));

  const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

  const isSupportedSettingValue = (value) => {
    if (['boolean', 'string', 'number'].includes(typeof value)) return true;
    if (value === null) return true;
    return false;
  };

  const mergeSettings = (base, override) => {
    const next = cloneSettings(base || {});
    if (!isPlainObject(override)) return next;

    Object.keys(override).forEach((key) => {
      if (isPlainObject(next[key]) && isPlainObject(override[key])) {
        next[key] = mergeSettings(next[key], override[key]);
        return;
      }
      if (isSupportedSettingValue(override[key])) next[key] = override[key];
    });

    return next;
  };

  let settingsState = cloneSettings(DEFAULT_SETTINGS);

  let pendingSettingsWrite = Promise.resolve();

  const getSettingValue = (path) => {
    if (!path) return undefined;
    return String(path).split('.').reduce((acc, key) => (isPlainObject(acc) ? acc[key] : undefined), settingsState);
  };

  const saveSettings = (fields) => {
    const actor = workspaceUserId;
    const write = pendingSettingsWrite.then(async () => {
      if (!actor || signal.aborted || actor !== sessionUserId()) throw new Error('Sessão alterada.');
      const patch = {};
      fields.forEach(({ path, value }) => {
        if (getSettingValue(path) === value) return;
        const [section, key] = path.split('.');
        patch[section] ||= cloneSettings(settingsState[section] || {});
        patch[section][key] = value;
      });
      const sections = Object.keys(patch);
      if (!sections.length) return false;

      const service = window.Doke?.services?.profile;
      if (!service?.updateCurrentSettings) throw new Error('Persistência das preferências indisponível.');
      const saved = await service.updateCurrentSettings(patch);
      if (signal.aborted || actor !== sessionUserId()) throw new Error('Sessão alterada.');
      if (!sections.every((section) => isPlainObject(saved?.[section]))) {
        throw new Error('O servidor não confirmou o salvamento.');
      }
      settingsState = mergeSettings(DEFAULT_SETTINGS, saved);
      return true;
    });
    pendingSettingsWrite = write.catch(() => {});
    return write;
  };

  const getInputValue = (input) => {
    if (!input) return '';
    if (input.type === 'checkbox') return Boolean(input.checked);
    return String(input.value || '').trim();
  };

  const setInputValue = (input, value) => {
    if (!input) return;
    if (input.type === 'checkbox') {
      input.checked = Boolean(value);
      return;
    }
    input.value = value == null ? '' : String(value);
  };

  const settingsFieldInputs = Array.from(document.querySelectorAll('[data-settings-field]'));
  const settingsSaveButtons = Array.from(document.querySelectorAll('[data-settings-save-panel]'));
  const settingsResetButtons = Array.from(document.querySelectorAll('[data-settings-reset-panel]'));
  const narrowBreakpoint = 1180;

  const isMobileSettings = () => window.innerWidth <= 760;
  const isNarrowSettings = () => window.innerWidth <= narrowBreakpoint;

  const verificationCopy = settingsRoot.querySelector('[data-settings-verification-copy]');
  const verificationBadge = settingsRoot.querySelector('[data-settings-verification-badge]');
  const verificationLink = settingsRoot.querySelector('[data-settings-verification-link]');
  let verificationRequest = null;

  const setVerificationStatus = (status) => {
    const presentation = {
      loading: ['Consultando o status da verificação…', ''],
      not_started: ['Envie seus documentos para iniciar a análise.', 'Iniciar verificação'],
      submitted: ['Seus documentos foram enviados e aguardam análise.', 'Acompanhar verificação'],
      under_review: ['Seus documentos estão em análise.', 'Acompanhar verificação'],
      verified: ['Sua identidade foi confirmada. A análise dos documentos foi concluída.', ''],
      rejected: ['A análise solicitou ajustes nos dados ou documentos.', 'Revisar verificação'],
      unavailable: ['Não foi possível consultar o status aqui.', 'Consultar verificação']
    };
    const [copy, label] = presentation[status] || presentation.unavailable;
    verificationCopy.textContent = copy;
    verificationBadge.hidden = status !== 'verified';
    verificationLink.hidden = !label;
    if (label) verificationLink.textContent = label;
  };

  const loadVerificationStatus = () => {
    if (!verificationCopy || !verificationBadge || !verificationLink || !workspaceUserId) return;
    const actor = workspaceUserId;
    const requestGeneration = generation;
    if (verificationRequest?.actor === actor && verificationRequest.generation === requestGeneration) return;
    const repository = window.Doke?.repositories?.professionalProfiles;
    setVerificationStatus('loading');
    const request = { actor, generation: requestGeneration };
    verificationRequest = request;
    const isCurrent = () => !signal.aborted && settingsRoot.isConnected
      && verificationRequest === request && generation === requestGeneration && sessionUserId() === actor;

    Promise.resolve().then(() => {
      if (!repository?.getByUserId) throw new Error('Perfil profissional indisponível.');
      return repository.getByUserId(actor);
    }).then((profile) => {
      if (!isCurrent()) return;
      setVerificationStatus(profile?.userId === actor ? profile.verificationStatus : 'unavailable');
    }).catch(() => {
      if (isCurrent()) setVerificationStatus('unavailable');
    }).finally(() => {
      if (verificationRequest === request) verificationRequest = null;
    });
  };

  const getAvailablePanelNames = () => new Set(panels.filter((panel) => panel.dataset.settingsAccess !== 'denied').map((panel) => panel.dataset.settingsPanel).filter(Boolean));

  const normalizeRole = (value) => {
    const role = String(value || '').trim().toLowerCase();
    if (role === 'pro' || role === 'worker' || role === 'profissional') return 'professional';
    if (role === 'customer' || role === 'user') return 'client';
    return role;
  };

  const syncBrowserPermission = () => {
    const copy = settingsRoot.querySelector('[data-settings-browser-alerts]');
    if (!copy) return;
    const status = typeof window.Notification === 'function' ? window.Notification.permission : 'unsupported';
    copy.textContent = ({
      granted: 'Este navegador permite notificações da Kontrat.',
      denied: 'Este navegador bloqueia as notificações da Kontrat.',
      default: 'A permissão de notificações ainda não foi definida neste navegador.',
      unsupported: 'Este navegador não disponibiliza notificações para o site.'
    })[status] || '';
  };

  let availabilityRequest = null;
  const loadAvailability = () => {
    const copy = settingsRoot.querySelector('[data-settings-availability-copy]');
    const link = settingsRoot.querySelector('[data-settings-availability-link]');
    const actor = workspaceUserId;
    const version = generation;
    if (!copy || !link || !actor || availabilityRequest?.version === version) return;
    const request = { version };
    availabilityRequest = request;
    const isCurrent = () => !signal.aborted && settingsRoot.isConnected
      && availabilityRequest === request && generation === version && sessionUserId() === actor;

    link.href = 'perfil-profissional.html#profile-ads';
    link.textContent = 'Gerenciar anúncios';
    copy.textContent = 'Consultando seus anúncios…';
    Promise.resolve().then(async () => {
      if (!window.Doke?.repositories?.services && !window.Doke?.services?.services) {
        await import('../repositories/services-repository.js?v=20261214-marca-v2');
      }
      if (!window.Doke?.services?.services) {
        await import('../services/services-service.js?v=20261214-marca-v2');
      }
      if (!isCurrent()) return null;
      return window.Doke.services.services.listByProfessional(actor, { status: ['active', 'inactive', 'draft'] });
    }).then((items) => {
      if (!isCurrent()) return;
      if (!Array.isArray(items)) throw new Error("Lista de anúncios indisponível.");
      const count = items.length;
      if (!count) {
        copy.textContent = 'Você ainda não tem anúncios. Defina seus horários ao criar o primeiro.';
        link.href = 'anunciar-servico.html';
        link.textContent = 'Criar primeiro anúncio';
      } else {
        copy.textContent = count === 1
          ? 'Você tem 1 anúncio. Edite os horários no próprio anúncio.'
          : `Você tem ${count} anúncios. Edite os horários de cada um na lista.`;
      }
    }).catch(() => {
      if (isCurrent()) copy.textContent = 'Não foi possível consultar seus anúncios aqui. Confira a lista no perfil.';
    }).finally(() => {
      if (availabilityRequest === request) availabilityRequest = null;
    });
  };

  const applyAccountSurface = (user) => {
    const isProfessional = normalizeRole(user?.role || user?.type) === 'professional';
    const walletCopy = settingsRoot.querySelector('[data-settings-wallet-copy]');
    if (walletCopy) walletCopy.textContent = isProfessional
      ? 'Veja movimentações e comprovantes e gerencie sua conta de recebimento.'
      : 'Veja suas movimentações e comprovantes na Carteira.';
    professionalOnlyItems.forEach((item) => {
      item.hidden = !isProfessional;
      item.setAttribute('aria-hidden', String(!isProfessional));
    });
    clientOnlyItems.forEach((item) => {
      item.hidden = isProfessional;
      item.setAttribute('aria-hidden', String(isProfessional));
    });
    professionalPanels.forEach((panel) => {
      panel.dataset.settingsAccess = isProfessional ? 'allowed' : 'denied';
      if (!isProfessional) {
        panel.hidden = true;
        panel.classList.remove('is-active');
      }
    });
    pageBody.dataset.settingsAccountRole = isProfessional ? 'professional' : 'client';
    updateSectionVisibility();
    return isProfessional;
  };

  const normalizePanelName = (panelName) => {
    const normalized = String(panelName || '').trim().replace(/^#/, '');
    if (!normalized) return '';
    return getAvailablePanelNames().has(normalized) ? normalized : '';
  };

  const getRequestedPanelName = () => {
    const params = new URLSearchParams(window.location.search);
    return String(params.get('tab') || params.get('settings') || window.location.hash || '').trim().replace(/^#/, '');
  };

  const getPanelFromLocation = () => normalizePanelName(getRequestedPanelName());

  const syncLocationPanel = (panelName, { fromMenu = false } = {}) => {
    const url = new URL(window.location.href);
    url.searchParams.delete('settings');
    url.hash = '';
    if (panelName) url.searchParams.set('tab', panelName);
    else url.searchParams.delete('tab');
    if (url.href === window.location.href) return;

    const state = { ...window.history.state, settingsPanel: panelName || null, settingsFromMenu: fromMenu };
    if (fromMenu) window.history.pushState(state, '', url);
    else window.history.replaceState(state, '', url);
  };

  let currentPanelName = 'profile';

  const syncNavigationSelection = () => {
    const showingList = pageBody.classList.contains('settings-narrow-menu-mode');
    sidebarItems.forEach((item) => {
      if (!item.dataset.settingsTab) return;
      const selected = !showingList && item.dataset.settingsTab === currentPanelName;
      item.classList.toggle('is-active', selected);
      item.setAttribute('aria-selected', String(selected));
      if (selected) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
  };

  const focusCurrentControl = () => {
    if (pageBody.classList.contains('settings-narrow-menu-mode')) {
      const activeItem = sidebarItems.find((item) => item.dataset.settingsTab === currentPanelName && !item.hidden);
      (activeItem || searchInputs[0])?.focus();
      return;
    }
    if (settingsRoot.querySelector('[data-settings-panels]').hidden) {
      mobileBackButton?.focus();
      return;
    }
    const heading = panels.find((panel) => !panel.hidden)?.querySelector('h1');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  };

  const setNarrowMenuMode = (isMenuMode) => {
    if (!isNarrowSettings()) {
      pageBody.classList.remove('settings-mobile-menu-mode', 'settings-narrow-menu-mode', 'settings-narrow-panel-mode');
      syncNavigationSelection();
      return;
    }

    pageBody.classList.toggle('settings-narrow-menu-mode', isMenuMode);
    pageBody.classList.toggle('settings-narrow-panel-mode', !isMenuMode);
    pageBody.classList.toggle('settings-mobile-menu-mode', isMenuMode && isMobileSettings());
    syncNavigationSelection();
  };

  const activateTab = (panelName, { scroll = true, updateLocation = true, fromMenu = false } = {}) => {
    const normalizedPanelName = normalizePanelName(panelName);
    if (!normalizedPanelName) return;

    currentPanelName = normalizedPanelName;
    syncNavigationSelection();

    panels.forEach((panel) => {
      const isActive = panel.dataset.settingsPanel === normalizedPanelName;
      panel.classList.toggle('is-active', isActive);
      panel.hidden = !isActive;
    });

    if (normalizedPanelName === 'professional') loadVerificationStatus();
    if (normalizedPanelName === 'availability') loadAvailability();
    if (normalizedPanelName === 'notifications') syncBrowserPermission();

    if (updateLocation) syncLocationPanel(normalizedPanelName, { fromMenu });

    if (isNarrowSettings()) {
      setNarrowMenuMode(false);
      document.querySelector('.settings-main')?.scrollTo({ top: 0, behavior: 'auto' });
      if (fromMenu) focusCurrentControl();
      return;
    }

    if (scroll) {
      document.querySelector('.settings-content')?.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const updateSectionVisibility = () => {
    sectionBlocks.forEach((section) => {
      const items = Array.from(section.querySelectorAll('.settings-sidebar__item'));
      section.hidden = !items.some((item) => !item.hidden);
    });
  };

  const filterSettings = (rawQuery) => {
    const query = String(rawQuery || '').trim().toLowerCase();

    sidebarItems.forEach((item) => {
      const label = item.textContent.toLowerCase();
      const excludedByAccount = item.getAttribute('aria-hidden') === 'true';
      item.hidden = excludedByAccount || (Boolean(query) && !label.includes(query));
    });

    updateSectionVisibility();
    const empty = document.querySelector('[data-settings-search-empty]');
    const hasOptions = sidebarItems.some((item) => !item.hidden);
    if (empty) empty.hidden = !query || hasOptions;
    settingsRoot.querySelector('[data-settings-groups]').hidden = !hasOptions;
  };

  const updateSearchClearState = () => {
    const hasValue = searchInputs.some((input) => Boolean(input.value.trim()));
    sidebarSearchForms.forEach((form) => form.classList.toggle('has-value', hasValue));
    searchClearButtons.forEach((button) => {
      button.disabled = !hasValue;
    });
  };

  const syncSearchInputs = (source) => {
    const value = source?.value || '';
    searchInputs.forEach((input) => {
      if (input !== source) input.value = value;
    });
    filterSettings(value);
    updateSearchClearState();
  };

  const setMobileSearchOpen = (open) => {
    if (!mobileSearchToggle) return;

    if (!mobileSearchForm) {
      mobileSearchToggle.setAttribute('aria-expanded', 'false');
      if (open) {
        document.querySelector('[data-settings-search-input]')?.focus();
      }
      return;
    }

    mobileSearchForm.hidden = !open;
    mobileSearchToggle.setAttribute('aria-expanded', String(open));
    document.querySelector('.settings-mobile-header')?.classList.toggle('is-search-open', open);
    if (open) {
      mobileSearchInput?.focus();
      return;
    }
    mobileSearchInput?.blur();
  };

  const getCurrentSession = () => {
    try {
      return window.DokeAuth?.service?.getSession?.() || window.Doke?.session?.getSession?.() || null;
    } catch {
      return null;
    }
  };

  const formatDateTime = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const syncSecuritySessionSurface = () => {
    if (!securitySessionSummary && !securitySessionMeta) return;

    const session = getCurrentSession();
    const user = session?.user || null;
    const issuedAt = formatDateTime(session?.issuedAt);
    const userLabel = user?.email || user?.name || '';

    if (securitySessionSummary) {
      securitySessionSummary.textContent = user
        ? (userLabel ? `Sessão ativa para ${userLabel}.` : 'Sessão ativa neste dispositivo.')
        : 'Nenhuma sessão autenticada neste dispositivo.';
    }

    if (securitySessionMeta) {
      securitySessionMeta.textContent = user
        ? (issuedAt ? `Sessão iniciada em ${issuedAt}.` : '')
        : 'Entre novamente para acessar pedidos, mensagens e carteira.';
    }

  securitySignOutButtons.forEach((button) => {
      button.disabled = !user;
      button.setAttribute('aria-disabled', String(!user));
    });
  };

  const signOutFromSettings = async (button) => {
    if (!button || button.disabled) return;
    const originalLabel = button.dataset.settingsOriginalLabel || button.textContent.trim();
    button.dataset.settingsOriginalLabel = originalLabel;
    button.textContent = 'Saindo...';
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');

    try {
      if (window.DokeAuth?.service?.logout) {
        await window.DokeAuth.service.logout({ redirect: true, redirectTo: 'auth/login.html' });
        return;
      }
      window.Doke?.session?.clear?.();
      const navigation = window.DokeNavigationLifecycle?.navigation?.go || window.Doke?.navigation?.go || window.DokeNavigate;
      if (typeof navigation === 'function') {
        await navigation('auth/login.html', { replace: true, forceDocument: true, source: 'settings-sign-out' });
      } else {
        window.location.replace('auth/login.html');
      }
    } catch (error) {
      console.warn('[Doke] Não foi possível encerrar a sessão pelas configurações.', error);
      button.textContent = originalLabel;
      button.disabled = false;
      button.setAttribute('aria-busy', 'false');
    }
  };

  sidebarItems.forEach((button) => {
    button.addEventListener('click', () => {
      if (!button.dataset.settingsTab) return;
      activateTab(button.dataset.settingsTab, {
        fromMenu: isNarrowSettings() && pageBody.classList.contains('settings-narrow-menu-mode')
      });
    }, { signal });
  });

  searchInputs.forEach((input) => {
    input.addEventListener('input', () => syncSearchInputs(input), { signal });
  });

  sidebarSearchForms.forEach((form) => {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      syncSearchInputs(form.querySelector('[data-settings-search-input]'));
    }, { signal });
  });

  searchClearButtons.forEach((button) => {
    button.addEventListener('click', () => {
      searchInputs.forEach((input) => {
        input.value = '';
      });
      filterSettings('');
      updateSearchClearState();
      button.closest('[data-settings-search-form]')?.querySelector('[data-settings-search-input]')?.focus();
    }, { signal });
  });

  mobileSearchToggle?.addEventListener('click', () => {
    const isOpen = mobileSearchToggle.getAttribute('aria-expanded') === 'true';
    setMobileSearchOpen(!isOpen);
  }, { signal });

  mobileSearchClose?.addEventListener('click', () => setMobileSearchOpen(false), { signal });

  mobileSearchForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    filterSettings(mobileSearchInput?.value || '');
  }, { signal });

  mobileBackButton?.addEventListener('click', () => {
    setMobileSearchOpen(false);
    if (window.history.state?.settingsFromMenu && getPanelFromLocation()) {
      window.history.back();
      return;
    }
    syncLocationPanel(null);
    setNarrowMenuMode(true);
    focusCurrentControl();
  }, { signal });


  const getProfileService = () => window.Doke?.services?.profile || null;

  const getProfileField = (name) => profileFields.find((field) => field.dataset.profileField === name);

  const profileInitialsFromName = (value) => {
    const parts = String(value || '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
    return parts.length ? parts.map((part) => part.charAt(0).toUpperCase()).join('') : 'DK';
  };

  const renderProfileMedia = (profile = {}) => {
    const avatarUrl = String(profile.avatarUrl || '').trim();
    const coverUrl = String(profile.coverUrl || '').trim();
    const avatarAction = settingsRoot.querySelector('[data-settings-avatar-action]');
    const coverAction = settingsRoot.querySelector('[data-settings-cover-action]');
    if (avatarAction) avatarAction.textContent = avatarUrl ? 'Alterar foto' : 'Adicionar foto';
    if (coverAction) coverAction.textContent = coverUrl ? 'Alterar capa' : 'Adicionar capa';
    if (profileAvatar) {
      profileAvatar.hidden = !avatarUrl;
      if (avatarUrl) profileAvatar.src = avatarUrl;
      else profileAvatar.removeAttribute('src');
    }
    if (profileInitials) {
      profileInitials.hidden = Boolean(avatarUrl);
      profileInitials.textContent = profileInitialsFromName(profile.name);
    }
    if (profileCover) {
      profileCover.hidden = !coverUrl;
      if (coverUrl) profileCover.src = coverUrl;
      else profileCover.removeAttribute('src');
    }
    if (profileCoverFallback) profileCoverFallback.hidden = Boolean(coverUrl);
  };

  const setMediaFeedback = (message, isError = false) => {
    if (!profileMediaFeedback) return;
    profileMediaFeedback.hidden = !message;
    profileMediaFeedback.textContent = message || '';
    profileMediaFeedback.dataset.state = isError ? 'error' : 'success';
  };

  const updateProfileMedia = async (input) => {
    const service = getProfileService();
    const file = input.files?.[0];
    const mediaKind = input.dataset.settingsProfileMedia;
    const field = mediaKind === 'cover' ? 'coverUrl' : 'avatarUrl';
    if (!file || !service?.prepareLocalImage || !service?.updateCurrentProfile) return;
    const previousProfile = { ...(persistedProfile || {}) };
    try {
      setMediaFeedback('Preparando imagem...');
      const url = await service.prepareLocalImage(file);
      persistedProfile = { ...previousProfile, [field]: url };
      renderProfileMedia(persistedProfile);
      setMediaFeedback('Salvando...');
      persistedProfile = await service.updateCurrentProfile({ [field]: url });
      renderProfileMedia(persistedProfile);
      setMediaFeedback(mediaKind === 'cover' ? 'Capa atualizada.' : 'Foto atualizada.');
    } catch (error) {
      persistedProfile = previousProfile;
      renderProfileMedia(persistedProfile);
      setMediaFeedback(error?.message || 'Não foi possível atualizar a imagem.', true);
    } finally {
      input.value = '';
    }
  };

  const renderWorkspaceProfile = (profile, preserveDrafts) => {
    persistedProfile = profile;
    profileFields.forEach((field) => {
      if (preserveDrafts && field.hasAttribute('data-settings-profile-dirty')) return;
      const key = field.dataset.profileField;
      const value = key === 'interests' && Array.isArray(profile.interests)
        ? profile.interests.join(', ')
        : profile[key] || '';
      setInputValue(field, value);
    });
    renderProfileMedia(profile);
    if (profileError) profileError.textContent = '';
  };

  const saveProfile = async (button) => {
    const service = getProfileService();
    if (!service?.updateCurrentProfile || !profileForm) return;
    const payload = Object.fromEntries(new FormData(profileForm).entries());
    if (profileError) profileError.textContent = '';
    setButtonSubmittingFeedback(button);
    try {
      persistedProfile = await service.updateCurrentProfile(payload);
      profileFields.forEach((field) => {
        if (getInputValue(field) === String(payload[field.name] || '').trim()) field.removeAttribute('data-settings-profile-dirty');
      });
      renderProfileMedia(persistedProfile);
      setButtonSavedFeedback(button);
    } catch (error) {
      if (profileError) profileError.textContent = error?.message || 'Não foi possível salvar o perfil.';
      restoreButtonPendingLabel(button);
      button.setAttribute('data-action-state', 'error');
      button.setAttribute('aria-busy', 'false');
    } finally {
      button.disabled = false;
    }
  };

  const syncSettingsFieldInputs = () => {
    settingsFieldInputs.forEach((input) => {
      const value = getSettingValue(input.dataset.settingsField);
      if (value === undefined) return;
      setInputValue(input, value);
    });
  };

  const syncSupportSurface = () => {
    const support = settingsState.support || {};
    const topic = support.topic || 'Pedido ou orçamento';
    const hasMessage = Boolean(String(support.message || '').trim());

    if (supportDraftSummary) {
      supportDraftSummary.textContent = hasMessage
        ? `Rascunho salvo para ${topic.toLowerCase()}.`
        : 'Nenhum rascunho salvo.';
    }
  };

  const getPanelFields = (panelName) => {
    const panel = document.querySelector(`[data-settings-panel="${panelName}"]`);
    if (!panel) return [];
    return settingsFieldInputs.filter((input) => panel.contains(input));
  };

  const markPanelDirty = (input) => {
    const panel = input.closest('[data-settings-panel]');
    panel?.setAttribute('data-settings-dirty', 'true');
  };

  const pendingActionLabels = new WeakMap();

  const setButtonSubmittingFeedback = (button) => {
    if (!button || !button.hasAttribute('data-action-state')) return false;
    if (!pendingActionLabels.has(button)) {
      pendingActionLabels.set(button, button.getAttribute('aria-label'));
    }
    const loadingLabel = button.dataset.actionLoadingLabel || '';
    const setActionState = window.Doke?.stateContracts?.setActionState;
    if (typeof setActionState === 'function' && setActionState(button, 'submitting', loadingLabel)) {
      return true;
    }
    button.setAttribute('data-action-state', 'submitting');
    button.setAttribute('aria-busy', 'true');
    button.disabled = true;
    if (loadingLabel) button.setAttribute('aria-label', loadingLabel);
    return true;
  };

  const restoreButtonPendingLabel = (button) => {
    if (!button || !pendingActionLabels.has(button)) return;
    const originalAriaLabel = pendingActionLabels.get(button);
    pendingActionLabels.delete(button);
    if (originalAriaLabel === null) button.removeAttribute('aria-label');
    else button.setAttribute('aria-label', originalAriaLabel);
  };

  const setButtonSavedFeedback = (button, label = 'Salvo') => {
    if (!button) return;
    restoreButtonPendingLabel(button);
    const originalLabel = button.dataset.settingsOriginalLabel || button.textContent.trim();
    button.dataset.settingsOriginalLabel = originalLabel;
    button.textContent = label;
    button.setAttribute('data-action-state', 'success');
    button.setAttribute('aria-busy', 'false');
    window.setTimeout(() => {
      if (button.dataset.actionState !== 'success' || button.textContent !== label) return;
      button.textContent = originalLabel;
      button.setAttribute('data-action-state', 'idle');
    }, 1200);
  };

  const savePanelSettings = async (panelName, button) => {
    const fields = getPanelFields(panelName).map((input) => ({
      input,
      path: input.dataset.settingsField,
      value: getInputValue(input)
    }));
    const panel = button.closest('[data-settings-panel]');
    const saved = await saveSettings(fields);
    let hasDraft = false;
    fields.forEach(({ input, path, value }) => {
      if (getInputValue(input) !== value) hasDraft = true;
      else setInputValue(input, getSettingValue(path));
    });
    panel?.setAttribute('data-settings-dirty', String(hasDraft));
    syncSupportSurface();
    setButtonSavedFeedback(button, saved ? 'Salvo' : 'Sem alterações');
    if (!saved) return;
    document.dispatchEvent(new CustomEvent('doke:settings-updated', {
      detail: {
        section: panelName,
        settings: cloneSettings(settingsState)
      }
    }));
    document.dispatchEvent(new CustomEvent('doke:settings-profile-updated', {
      detail: {
        section: panelName,
        account: cloneSettings(settingsState.account || {}),
        professional: cloneSettings(settingsState.professional || {})
      }
    }));
  };

  const resetPanelFields = (panelName) => {
    getPanelFields(panelName).forEach((input) => {
      const value = getSettingValue(input.dataset.settingsField);
      if (value === undefined) return;
      setInputValue(input, value);
    });
    syncSupportSurface();
    document.querySelector(`[data-settings-panel="${panelName}"]`)?.setAttribute('data-settings-dirty', 'false');
  };

  settingsFieldInputs.forEach((input) => {
    input.addEventListener('input', () => markPanelDirty(input), { signal });
    input.addEventListener('change', () => markPanelDirty(input), { signal });
  });

  settingsSaveButtons.forEach((button) => {
    button.addEventListener('click', async (event) => {
      event.preventDefault();
      const panelName = normalizePanelName(button.dataset.settingsSavePanel);
      if (!panelName) return;
      button.dataset.settingsOriginalLabel ||= button.textContent.trim();
      if (button.hasAttribute('data-action-state')) {
        setButtonSubmittingFeedback(button);
      } else {
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
      }
      try {
        await savePanelSettings(panelName, button);
      } catch (error) {
        restoreButtonPendingLabel(button);
        button.textContent = 'Tentar novamente';
        button.setAttribute('data-action-state', 'error');
        button.setAttribute('aria-busy', 'false');
        console.warn('[Doke] Não foi possível salvar a seção.', error);
      } finally {
        button.disabled = false;
      }
    }, { signal });
  });

  settingsResetButtons.forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault();
      const panelName = normalizePanelName(button.dataset.settingsResetPanel);
      if (!panelName) return;
      resetPanelFields(panelName);
    }, { signal });
  });

  profileSaveButton?.addEventListener('click', (event) => {
    event.preventDefault();
    saveProfile(profileSaveButton);
  }, { signal });

  profileFields.forEach((field) => {
    field.addEventListener('input', () => {
      if (profileError) profileError.textContent = '';
      if (field.dataset.profileField === 'name' && profileInitials) {
        profileInitials.textContent = profileInitialsFromName(field.value);
      }
    }, { signal });
  });

  profileMediaInputs.forEach((input) => {
    input.addEventListener('change', () => updateProfileMedia(input), { signal });
  });

  securitySignOutButtons.forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault();
      signOutFromSettings(button);
    }, { signal });
  });

  const navigation = settingsRoot.querySelector('[data-settings-nav]');
  const navSkeleton = settingsRoot.querySelector('[data-settings-nav-skeleton]');
  const feedback = settingsRoot.querySelector('[data-settings-feedback]');
  const feedbackText = settingsRoot.closest('main').querySelector('[data-settings-status]');
  const errorPanel = feedback.querySelector('[data-settings-error]');
  const errorMessage = errorPanel.querySelector('[data-settings-error-message]');
  const retryButton = settingsRoot.querySelector('[data-settings-retry]');
  const panelHost = settingsRoot.querySelector('[data-settings-panels]');
  const bootstrapSkeleton = settingsRoot.querySelector('[data-settings-hydration-pending]');
  // Keep the actual panel in layout; these decorative blocks never size it.
  const skeletonParts = '.settings-card :is(h1, h2, h3, p, .settings-field, .settings-avatar, .settings-cover-preview, .toggle-switch, .doke-btn)';
  panelHost.querySelectorAll(skeletonParts).forEach((part) => {
    if (part.parentElement.closest(skeletonParts) || part.querySelector(':scope > .settings-skeleton-block')) return;
    const block = document.createElement('span');
    block.className = 'settings-skeleton-block doke-page-hydration-skeleton__block';
    block.setAttribute('aria-hidden', 'true');
    part.append(block);
  });
  let workspaceUserId = '';
  let confirmed = false;
  let readInFlight = null;
  let unresolvedRead = null;
  let generation = 0;
  let retireHydration = null;

  const sessionUserId = () => String(window.Doke?.session?.getCurrentUser?.()?.id || '');

  const showStatus = (state, message) => {
    const loading = state === 'loading';
    const failed = state === 'error' || state === 'stale';
    settingsRoot.toggleAttribute('data-settings-feedback-visible', loading || failed);
    feedback.dataset.settingsCommunication = state;
    feedback.hidden = !failed;
    panelHost.toggleAttribute('data-settings-panel-skeleton', loading);
    if (loading) panelHost.setAttribute('aria-hidden', 'true');
    else panelHost.removeAttribute('aria-hidden');
    panelHost.hidden = state === 'error';
    if (bootstrapSkeleton) bootstrapSkeleton.hidden = true;
    errorPanel.hidden = !failed;
    retryButton.disabled = !failed;
    if (failed) errorMessage.textContent = message;
    if (feedbackText.textContent !== message) feedbackText.textContent = message;
    panelHost.inert = state !== 'ready';
  };

  const displayInitialNavigation = (user) => {
    applyAccountSurface(user);
    syncSecuritySessionSurface();
    navigation.hidden = false;
    navSkeleton.hidden = true;
    pageBody.setAttribute('data-settings-account-ready', '');
    const requestedPanel = getPanelFromLocation();
    activateTab(requestedPanel || 'profile', { scroll: false, updateLocation: false });
    setNarrowMenuMode(isNarrowSettings() && !requestedPanel);
    filterSettings(searchInputs[0]?.value);
  };

  const syncWorkspaceSettings = (settings, preserveDrafts) => {
    settingsState = mergeSettings(DEFAULT_SETTINGS, settings);
    if (preserveDrafts) {
      settingsFieldInputs.forEach((input) => {
        if (input.closest('[data-settings-dirty="true"]')) return;
        setInputValue(input, getSettingValue(input.dataset.settingsField));
      });
    } else {
      syncSettingsFieldInputs();
    }
    syncSupportSurface();
    syncSecuritySessionSurface();
  };

  const loadWorkspace = () => {
    if (readInFlight) return readInFlight;
    const thisRead = generation;
    const initial = !confirmed;
    const active = () => !signal.aborted && thisRead === generation && settingsRoot.isConnected;
    const hydration = initial ? window.DokePageHydration?.create?.({
      page: 'configuracoes',
      root: settingsRoot,
      waitFor: ['settings-data'],
      pendingSelectors: '[data-settings-hydration-pending]',
      errorSelectors: [],
      skeletonMode: 'never',
      maxDuration: 10000,
      hasItems: () => true
    }) : null;
    hydration?.start();
    if (hydration) retireHydration = () => hydration.error(new Error('Sessão alterada.'), { source: 'settings-controller' });
    if (initial) {
      settingsRoot.dataset.viewState = 'loading';
      if (navigation.hidden) setNarrowMenuMode(false);
    }
    if (initial) showStatus('loading', 'Carregando suas configurações…');
    else showStatus('refreshing', 'Atualizando configurações…');
    let watchdog;
    let finished = false;
    const read = async () => {
      if (initial) {
        const access = window.Doke?.services?.accountAccess;
        const result = await access?.guardPage?.({
          name: 'settings-account-access',
          source: 'configuracoes.html',
          loginRedirect: 'auth/login.html'
        });
        if (!active() || finished) return null;
        if (!result?.allowed || !result.user?.id) throw new Error('Identidade indisponível.');
        workspaceUserId = String(result.user.id);
        if (sessionUserId() !== workspaceUserId) throw new Error('Sessão alterada.');
        if (navigation.hidden) displayInitialNavigation(result.user);
      }
      const service = getProfileService();
      if (!service?.readCurrentSettingsWorkspace) throw new Error('Autoridade de configurações indisponível.');
      return service.readCurrentSettingsWorkspace();
    };
    const deadline = new Promise((_, reject) => {
      watchdog = window.setTimeout(() => reject(new Error('Tempo limite de configurações.')), 9000);
    });
    // The transport may outlive the UI deadline. Serialize retries for this
    // generation, and do not start a queued read after its own deadline.
    const previous = unresolvedRead?.generation === thisRead ? unresolvedRead.promise : null;
    const startRead = () => {
      if (!active() || finished) return null;
      const promise = read();
      const current = { generation: thisRead, promise };
      unresolvedRead = current;
      const release = () => {
        if (unresolvedRead === current) unresolvedRead = null;
      };
      promise.then(release, release);
      return promise;
    };
    const pending = previous ? previous.then(startRead, startRead) : startRead();
    const attempt = Promise.race([pending, deadline]).then((snapshot) => {
      if (!active()) return;
      if (!snapshot || snapshot.userId !== workspaceUserId || sessionUserId() !== workspaceUserId) {
        throw new Error('Sessão alterada.');
      }
      syncWorkspaceSettings(snapshot.settings, confirmed);
      renderWorkspaceProfile(snapshot.profile, confirmed);
      confirmed = true;
      showStatus('ready', 'Configurações carregadas.');
      updateSearchClearState();
      if (initial) {
        activeReadyRoot = settingsRoot;
        if (hydration) hydration.ready({ hasItems: true });
        else settingsRoot.dataset.viewState = 'ready';
      }
    }).catch((error) => {
      if (!active()) return;
      if (initial) {
        navSkeleton.hidden = true;
        hydration?.error(error, { source: 'settings-controller' });
        settingsRoot.dataset.viewState = 'error';
      }
      showStatus(initial ? 'error' : 'stale', initial
        ? 'Não foi possível carregar suas configurações.'
        : 'Não foi possível atualizar. Os dados exibidos podem estar desatualizados.');
      if (initial && isNarrowSettings() && !navigation.hidden) setNarrowMenuMode(false);
    }).finally(() => {
      finished = true;
      window.clearTimeout(watchdog);
      if (readInFlight === attempt) {
        readInFlight = null;
        retireHydration = null;
      }
    });
    readInFlight = attempt;
    return attempt;
  };

  profileFields.forEach((field) => {
    field.addEventListener('input', () => field.setAttribute('data-settings-profile-dirty', ''), { signal });
  });
  retryButton.addEventListener('click', () => {
    if (readInFlight) return;
    loadWorkspace().then(() => {
      if (confirmed && !panelHost.inert && isNarrowSettings()) focusCurrentControl();
    });
  }, { signal });

  document.addEventListener('doke:auth-session-change', () => {
    if (!workspaceUserId) return;
    if (sessionUserId() === workspaceUserId) {
      if (confirmed) loadWorkspace();
      return;
    }

    // Retire the old account's DOM and ignore any read that finishes later.
    generation++;
    retireHydration?.();
    retireHydration = null;
    confirmed = false;
    readInFlight = null;
    activeReadyRoot = null;
    panelHost.hidden = true;
    panelHost.inert = true;
    navigation.hidden = true;
    pageBody.removeAttribute('data-settings-account-ready');
    profileFields.forEach((field) => field.removeAttribute('data-settings-profile-dirty'));
    panels.forEach((panel) => panel.removeAttribute('data-settings-dirty'));
    loadWorkspace();
  }, { signal });

  if (window.DokeHomeDrawer?.create) {
    const initDrawer = window.DokeHomeDrawer.create({ signal });
    if (typeof initDrawer === 'function') initDrawer();
  }

  let wasNarrow = isNarrowSettings();
  let resizeRaf = null;
  window.addEventListener('focus', syncBrowserPermission, { signal });

  window.addEventListener('popstate', () => {
    const panelFromLocation = getPanelFromLocation();
    if (panelFromLocation) activateTab(panelFromLocation, { scroll: false, updateLocation: false });
    else if (isNarrowSettings()) setNarrowMenuMode(true);
    if (isNarrowSettings()) focusCurrentControl();
  }, { signal });

  window.addEventListener('resize', () => {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      const isNarrow = isNarrowSettings();
      if (isNarrow && !wasNarrow) {
        setNarrowMenuMode(true);
      }
      if (!isNarrow) {
        setNarrowMenuMode(false);
        setMobileSearchOpen(false);
      }
      wasNarrow = isNarrow;
    });
  }, { signal });

    activeInitialization = Promise.resolve(loadWorkspace()).finally(() => {
      activeInitialization = null;
    });
    return activeInitialization;
  };

  Promise.resolve(window.DokeInitSettings()).catch(() => {});
})();
