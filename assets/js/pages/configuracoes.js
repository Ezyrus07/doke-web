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


  const setInputValue = (input, value) => {
    if (!input) return;
    input.value = value == null ? '' : String(value);
  };

  const getInputValue = (input) => {
    if (!input) return '';
    if (input.type === 'checkbox') return Boolean(input.checked);
    return String(input.value || '').trim();
  };

  const narrowBreakpoint = 1180;

  const isMobileSettings = () => window.innerWidth <= 760;
  const isNarrowSettings = () => window.innerWidth <= narrowBreakpoint;

  const verificationCopy = settingsRoot.querySelector('[data-settings-verification-copy]');
  const verificationBadge = settingsRoot.querySelector('[data-settings-verification-badge]');
  const verificationLink = settingsRoot.querySelector('[data-settings-verification-link]');
  let verificationRequest = null;

  const setVerificationStatus = (status) => {
    const presentation = {
      loading: ['Consultando a verificação…', ''],
      not_started: ['Envie seus documentos para iniciar a análise.', 'Iniciar verificação'],
      submitted: ['Seus documentos foram enviados e aguardam análise.', 'Acompanhar verificação'],
      under_review: ['Seus documentos estão em análise.', 'Acompanhar verificação'],
      verified: ['Sua identidade foi confirmada. A análise dos documentos foi concluída.', ''],
      rejected: ['A análise solicitou ajustes nos dados ou documentos.', 'Revisar verificação'],
      unavailable: ['Não foi possível consultar a verificação aqui.', 'Consultar verificação']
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
    // Com a permissão dada, ou ainda não pedida, não há o que avisar.
    copy.textContent = ({
      denied: 'Este navegador bloqueia as notificações da Kontrat.',
      unsupported: 'Este navegador não disponibiliza notificações para o site.'
    })[status] || '';
    copy.hidden = !copy.textContent;
  };

  // Preferências de aviso: a política de entrega guarda por conta, neste aparelho.
  const syncNotificationPreferences = () => {
    const panel = settingsRoot.querySelector('[data-settings-panel="notifications"]');
    const delivery = window.Doke?.notificationDelivery;
    if (!panel || !delivery) return;
    const prefs = delivery.getPreferences();
    panel.querySelectorAll('[data-notification-pref]').forEach((input) => { input.checked = prefs[input.dataset.notificationPref] !== false; });
    panel.querySelector('[data-notification-priority-min]').value = prefs.priorityMin || 'silent';
    const active = delivery.isDndActive(prefs);
    const duration = panel.querySelector('[data-notification-dnd-duration]');
    const remaining = active ? Math.ceil((prefs.dndUntil - Date.now()) / 60000) : 0;
    duration.value = [...duration.options].find((option) => Number(option.value) >= remaining)?.value || '1440';
    panel.querySelector('[data-notification-dnd-copy]').textContent = active
      ? `Ligado até ${new Date(prefs.dndUntil).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.`
      : 'Segura os alertas na tela por um tempo.';
    panel.querySelectorAll('select[data-doke-select]').forEach((select) => {
      window.DokeLiteSelect?.enhance(select);
      window.DokeLiteSelect?.sync(select);
    });
    const scopes = prefs.mutedScopes || [];
    const list = panel.querySelector('[data-notification-muted-scopes-list]');
    panel.querySelector('[data-notification-muted-scopes]').hidden = scopes.length === 0;
    list.replaceChildren(...scopes.map((scope) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'doke-chip doke-btn';
      button.dataset.notificationUnmuteScope = scope;
      button.textContent = `${prefs.mutedScopeLabels?.[scope] || scope} ×`;
      return button;
    }));
  };

  settingsRoot.addEventListener('change', (event) => {
    const control = event.target;
    const delivery = window.Doke?.notificationDelivery;
    if (!delivery) return;
    if (control.matches('[data-notification-pref]')) delivery.setPreferences({ [control.dataset.notificationPref]: control.checked });
    else if (control.matches('[data-notification-priority-min]')) delivery.setPreferences({ priorityMin: control.value });
    else if (control.matches('[data-notification-dnd-duration]')) {
      const minutes = Number(control.value);
      delivery.setPreferences({ dndEnabled: minutes > 0, dndUntil: minutes > 0 ? Date.now() + minutes * 60000 : 0 });
    } else return;
    syncNotificationPreferences();
  }, { signal });

  settingsRoot.addEventListener('click', (event) => {
    const button = event.target.closest('[data-notification-unmute-scope]');
    if (!button) return;
    window.Doke?.notificationDelivery?.unmuteScope?.(button.dataset.notificationUnmuteScope);
    syncNotificationPreferences();
  }, { signal });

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
        await import('../repositories/services-repository.js?v=20261230-inicio-128');
      }
      if (!window.Doke?.services?.services) {
        await import('../services/services-service.js?v=20261224-textos-v1');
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
    const name = String(params.get('tab') || params.get('settings') || window.location.hash || '').trim().replace(/^#/, '');
    // Os atalhos tinham cada um a sua aba; os endereços antigos continuam valendo.
    return ['payments', 'support'].includes(name) ? 'shortcuts' : name;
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
    document.dispatchEvent(new CustomEvent('doke:settings-mode'));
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
    if (normalizedPanelName === 'address') window.KontratDeliveryAddress?.mount(settingsRoot.querySelector('[data-settings-address]'));
    if (normalizedPanelName === 'notifications') {
      syncBrowserPermission();
      syncNotificationPreferences();
    }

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
      const label = `${item.textContent} ${item.dataset.settingsKeywords || ''}`.toLowerCase();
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
    return parts.length ? parts.map((part) => part.charAt(0).toUpperCase()).join('') : 'K';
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
      setMediaFeedback(window.KontratErrorText(error, 'Não foi possível atualizar a imagem.'), true);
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

  // Quem decide se o @ pode mudar é o banco; a tela só avisa antes.
  let handleStatus = null;
  const loadHandleStatus = async () => {
    const field = getProfileField('handle');
    const hint = settingsRoot.querySelector('[data-settings-handle-hint]');
    const client = window.DokeSupabase?.getClient?.();
    if (!field || !hint || !client?.rpc) return;
    const { data, error } = await client.rpc('get_username_change_status');
    if (signal.aborted) return;
    handleStatus = error ? null : data;
    const next = handleStatus?.nextChangeAt ? new Date(handleStatus.nextChangeAt) : null;
    field.readOnly = Boolean(next);
    hint.hidden = !handleStatus;
    hint.textContent = next
      ? `Você pode trocar de novo em ${next.toLocaleDateString('pt-BR')}.`
      : handleStatus?.freeCorrection ? 'Conta nova: uma correção livre nas primeiras 48 horas.' : 'Pode ser trocado uma vez por mês.';
  };

  const confirmHandleChange = (handle) => {
    const current = String(persistedProfile?.handle || '').replace(/^@/, '').toLowerCase();
    if (!handleStatus || handleStatus.freeCorrection || !window.DokeDialog) return true;
    if (String(handle || '').trim().replace(/^@/, '').toLowerCase() === current) return true;
    return window.DokeDialog.confirm('Depois desta troca, você só poderá mudar de novo daqui a um mês. O @ atual fica reservado para você por 90 dias.', {
      title: 'Trocar o @?', confirmText: 'Trocar', cancelText: 'Voltar'
    });
  };

  const saveProfile = async (button) => {
    const service = getProfileService();
    if (!service?.updateCurrentProfile || !profileForm) return;
    const payload = Object.fromEntries(new FormData(profileForm).entries());
    if (profileError) profileError.textContent = '';
    if (!await confirmHandleChange(payload.handle)) return;
    setButtonSubmittingFeedback(button);
    try {
      persistedProfile = await service.updateCurrentProfile(payload);
      profileFields.forEach((field) => {
        if (getInputValue(field) === String(payload[field.name] || '').trim()) field.removeAttribute('data-settings-profile-dirty');
      });
      window.DokeFormAutosave?.clear(profileForm);
      renderProfileMedia(persistedProfile);
      setButtonSavedFeedback(button);
      loadHandleStatus();
    } catch (error) {
      if (profileError) profileError.textContent = window.KontratErrorText(error, 'Não foi possível salvar o perfil.');
      restoreButtonPendingLabel(button);
      button.setAttribute('data-action-state', 'error');
      button.setAttribute('aria-busy', 'false');
    } finally {
      button.disabled = false;
    }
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

  // Sair com o perfil editado e não salvo pede confirmação, em vez de perder o que foi digitado.
  const savedValue = (key) => {
    const value = persistedProfile?.[key];
    return String(Array.isArray(value) ? value.join(', ') : value || '').trim();
  };
  const hasUnsavedProfile = () => settingsRoot.isConnected && profileFields.some((field) =>
    field.hasAttribute('data-settings-profile-dirty') && getInputValue(field) !== savedValue(field.dataset.profileField));

  window.addEventListener('beforeunload', (event) => {
    if (!hasUnsavedProfile()) return;
    event.preventDefault();
    event.returnValue = '';
  }, { signal });

  // Navegação dentro do site não dispara beforeunload: o clique é segurado antes do roteador.
  let leaveConfirmed = false;
  window.addEventListener('click', async (event) => {
    const link = event.target.closest?.('a[href], [data-header-nav], [data-profile-logout]');
    if (!link || leaveConfirmed || !hasUnsavedProfile() || !window.DokeDialog) return;
    const href = link.getAttribute('data-header-nav') || link.getAttribute('href') || '';
    if (link.target === '_blank' || href.startsWith('#')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const leave = await window.DokeDialog.confirm('As alterações do perfil ainda não foram salvas.', {
      title: 'Sair sem salvar?', confirmText: 'Sair sem salvar', cancelText: 'Voltar'
    });
    if (!leave) return;
    leaveConfirmed = true;
    window.DokeFormAutosave?.clear(profileForm);
    profileFields.forEach((field) => field.removeAttribute('data-settings-profile-dirty'));
    link.click();
    leaveConfirmed = false;
  }, { signal, capture: true });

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

  // As chaves de privacidade salvam na hora; quem cumpre a escolha é o servidor.
  let privacySettings = {};
  const privacySwitches = [['searchable', 'searchable'], ['followLists', 'follow-lists']].map(([key, name]) => ({
    key,
    input: document.querySelector(`[data-settings-${name}]`),
    feedback: document.querySelector(`[data-settings-${name}-feedback]`)
  }));

  const renderPrivacy = (settings) => {
    privacySettings = { ...(settings?.privacy || {}) };
    privacySwitches.forEach(({ key, input, feedback }) => {
      if (input) input.checked = privacySettings[key] !== false;
      if (feedback) feedback.textContent = '';
    });
  };

  privacySwitches.forEach(({ key, input, feedback }) => input?.addEventListener('change', async () => {
    const value = input.checked;
    // Cada gravação leva a seção inteira: uma de cada vez, para uma não desfazer a outra.
    privacySwitches.forEach((other) => { if (other.input) other.input.disabled = true; });
    feedback.textContent = 'Salvando…';
    try {
      const saved = await window.Doke.services.profile.updateCurrentSettings({ privacy: { ...privacySettings, [key]: value } });
      if (saved?.privacy?.[key] !== value) throw new Error('O servidor não confirmou o salvamento.');
      privacySettings = { ...saved.privacy };
      feedback.textContent = 'Salvo.';
    } catch (error) {
      input.checked = !value;
      feedback.textContent = 'Não foi possível salvar. Tente novamente.';
    } finally {
      privacySwitches.forEach((other) => { if (other.input) other.input.disabled = false; });
    }
  }, { signal }));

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
      if (!service?.readCurrentSettingsWorkspace) throw new Error('Não foi possível concluir agora. Recarregue a página e tente de novo.');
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
      syncSecuritySessionSurface();
      renderPrivacy(snapshot.settings);
      renderWorkspaceProfile(snapshot.profile, confirmed);
      loadHandleStatus().catch(() => {});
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
