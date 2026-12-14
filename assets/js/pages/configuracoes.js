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
  const paymentSummary = document.querySelector('[data-settings-payment-summary]');
  const pixSummary = document.querySelector('[data-settings-pix-summary]');
  const focusFieldButtons = Array.from(document.querySelectorAll('[data-settings-focus-field]'));
  const availabilitySummaries = Array.from(document.querySelectorAll('[data-settings-availability-summary]'));
  const supportSummary = document.querySelector('[data-settings-support-summary]');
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

  const saveSettings = () => {
    const request = window.Doke?.services?.profile?.updateCurrentSettings?.(cloneSettings(settingsState));
    if (!request || typeof request.then !== 'function') return Promise.reject(new Error('Persistência das preferências indisponível.'));
    return request;
  };

  const getSettingValue = (path) => {
    if (!path) return undefined;
    return String(path).split('.').reduce((acc, key) => (isPlainObject(acc) ? acc[key] : undefined), settingsState);
  };

  const setSettingValue = (path, value) => {
    const keys = String(path || '').split('.').filter(Boolean);
    if (!keys.length) return false;

    let cursor = settingsState;
    keys.slice(0, -1).forEach((key) => {
      if (!isPlainObject(cursor[key])) cursor[key] = {};
      cursor = cursor[key];
    });

    const lastKey = keys[keys.length - 1];
    if (cursor[lastKey] === value) return false;
    cursor[lastKey] = value;
    return true;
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

  const preferenceInputs = Array.from(document.querySelectorAll('[data-settings-preference]'));
  const settingsFieldInputs = Array.from(document.querySelectorAll('[data-settings-field]'));
  const settingsSaveButtons = Array.from(document.querySelectorAll('[data-settings-save-panel]'));
  const settingsResetButtons = Array.from(document.querySelectorAll('[data-settings-reset-panel]'));
  const narrowBreakpoint = 1180;

  const isMobileSettings = () => window.innerWidth <= 760;
  const isNarrowSettings = () => window.innerWidth <= narrowBreakpoint;

  const getAvailablePanelNames = () => new Set(panels.filter((panel) => panel.dataset.settingsAccess !== 'denied').map((panel) => panel.dataset.settingsPanel).filter(Boolean));

  const normalizeRole = (value) => {
    const role = String(value || '').trim().toLowerCase();
    if (role === 'pro' || role === 'worker' || role === 'profissional') return 'professional';
    if (role === 'customer' || role === 'user') return 'client';
    return role;
  };

  const applyAccountSurface = (user) => {
    const isProfessional = normalizeRole(user?.role || user?.type) === 'professional';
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
    const provider = session?.provider || 'mock';
    const issuedAt = formatDateTime(session?.issuedAt || session?.updatedAt);
    const userLabel = user?.email || user?.name || 'Usuário local';

    if (securitySessionSummary) {
      securitySessionSummary.textContent = user
        ? `Sessão ativa para ${userLabel}.`
        : 'Nenhuma sessão autenticada neste dispositivo.';
    }

    if (securitySessionMeta) {
      securitySessionMeta.textContent = user
        ? `Provedor ${provider}${issuedAt ? ` · iniciada em ${issuedAt}` : ''}.`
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

  const syncPreferenceInputs = () => {
    preferenceInputs.forEach((input) => {
      const value = getSettingValue(input.dataset.settingsPreference);
      if (typeof value !== 'boolean') return;
      input.checked = value;
      input.closest('.settings-list-item')?.classList.toggle('is-disabled', !value);
    });
  };

  const syncSettingsFieldInputs = () => {
    settingsFieldInputs.forEach((input) => {
      const value = getSettingValue(input.dataset.settingsField);
      if (value === undefined) return;
      setInputValue(input, value);
    });
  };

  const maskPaymentKey = (value) => {
    const raw = String(value || '').trim();
    if (!raw) return 'Chave PIX não configurada.';
    if (raw.length <= 6) return raw;
    return `${raw.slice(0, 3)}•••${raw.slice(-3)}`;
  };

  const syncPaymentsSurface = () => {
    const payments = settingsState.payments || {};
    if (paymentSummary) {
      const method = payments.preferredMethod || 'Cartão principal';
      const receiptLabel = payments.autoReceipts ? 'comprovantes automáticos' : 'comprovantes manuais';
      paymentSummary.textContent = `${method} · ${receiptLabel}`;
    }
    if (pixSummary) {
      pixSummary.textContent = maskPaymentKey(payments.pixKey);
    }
  };

  const syncAvailabilitySurface = () => {
    const professional = settingsState.professional || {};
    availabilitySummaries.forEach((summary) => {
      const type = summary.dataset.settingsAvailabilitySummary;
      if (type === 'receiveOrders') {
        summary.textContent = professional.receiveOrders
          ? 'Seu perfil aparece como disponível para orçamentos.'
          : 'Seu perfil fica pausado para novas solicitações.';
      }
      if (type === 'urgentAvailability') {
        summary.textContent = professional.urgentAvailability
          ? 'Você aparece disponível para pedidos com prazo curto.'
          : 'Pedidos urgentes ficam ocultos do seu perfil.';
      }
    });
  };

  const syncSupportSurface = () => {
    const support = settingsState.support || {};
    const channel = support.preferredChannel || DEFAULT_SETTINGS.support.preferredChannel;
    const channelLabel = channel === DEFAULT_SETTINGS.support.preferredChannel ? 'Chat Kontrat' : channel;
    const topic = support.topic || 'Pedido ou orçamento';
    const hasMessage = Boolean(String(support.message || '').trim());

    if (supportSummary) {
      supportSummary.textContent = `${channelLabel} · ${topic}`;
    }

    if (supportDraftSummary) {
      supportDraftSummary.textContent = hasMessage
        ? `Rascunho salvo para ${topic.toLowerCase()}.`
        : 'Nenhum pedido de suporte salvo neste dispositivo.';
    }
  };

  const focusSettingsField = (path) => {
    const target = settingsFieldInputs.find((input) => input.dataset.settingsField === path);
    if (!target) return;
    const panel = target.closest('[data-settings-panel]');
    if (panel?.dataset.settingsPanel) activateTab(panel.dataset.settingsPanel, { scroll: false });
    target.focus({ preventScroll: false });
  };

  const getPanelFields = (panelName) => {
    const panel = document.querySelector(`[data-settings-panel="${panelName}"]`);
    if (!panel) return [];
    return settingsFieldInputs.filter((input) => panel.contains(input));
  };

  const collectPanelFields = (panelName) => {
    let changed = false;
    getPanelFields(panelName).forEach((input) => {
      const fieldPath = input.dataset.settingsField;
      if (!fieldPath) return;
      changed = setSettingValue(fieldPath, getInputValue(input)) || changed;
    });
    return changed;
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

  const setButtonSavedFeedback = (button) => {
    if (!button) return;
    restoreButtonPendingLabel(button);
    const originalLabel = button.dataset.settingsOriginalLabel || button.textContent.trim();
    button.dataset.settingsOriginalLabel = originalLabel;
    button.textContent = 'Salvo';
    button.setAttribute('data-action-state', 'success');
    button.setAttribute('aria-busy', 'false');
    window.setTimeout(() => {
      button.textContent = originalLabel;
      button.setAttribute('data-action-state', 'idle');
    }, 1200);
  };

  const savePanelSettings = async (panelName, button) => {
    const changed = collectPanelFields(panelName);
    const panel = document.querySelector(`[data-settings-panel="${panelName}"]`);
    if (changed) await saveSettings();
    panel?.setAttribute('data-settings-dirty', 'false');
    syncPaymentsSurface();
    syncAvailabilitySurface();
    syncSupportSurface();
    setButtonSavedFeedback(button);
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
    syncPaymentsSurface();
    syncAvailabilitySurface();
    syncSupportSurface();
    document.querySelector(`[data-settings-panel="${panelName}"]`)?.setAttribute('data-settings-dirty', 'false');
  };

  preferenceInputs.forEach((input) => {
    input.addEventListener('change', async () => {
      const preferencePath = input.dataset.settingsPreference;
      if (!preferencePath) return;
      const previousValue = getSettingValue(preferencePath);
      const changed = setSettingValue(preferencePath, Boolean(input.checked));
      input.closest('.settings-list-item')?.classList.toggle('is-disabled', !input.checked);
      if (!changed) return;
      try {
        await saveSettings();
      } catch (error) {
        setSettingValue(preferencePath, previousValue);
        input.checked = Boolean(previousValue);
        input.closest('.settings-list-item')?.classList.toggle('is-disabled', !input.checked);
        console.warn('[Doke] Não foi possível salvar a preferência.', error);
        return;
      }
      document.dispatchEvent(new CustomEvent('doke:settings-updated', {
        detail: {
          path: preferencePath,
          value: Boolean(input.checked),
          settings: cloneSettings(settingsState)
        }
      }));
    }, { signal });
  });

  settingsFieldInputs.forEach((input) => {
    input.addEventListener('input', () => markPanelDirty(input), { signal });
    input.addEventListener('change', () => markPanelDirty(input), { signal });
  });

  settingsSaveButtons.forEach((button) => {
    button.addEventListener('click', async (event) => {
      event.preventDefault();
      const panelName = normalizePanelName(button.dataset.settingsSavePanel);
      if (!panelName) return;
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

  focusFieldButtons.forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault();
      focusSettingsField(button.dataset.settingsFocusField);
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
    syncPreferenceInputs();
    if (preserveDrafts) {
      settingsFieldInputs.forEach((input) => {
        if (input.closest('[data-settings-dirty="true"]')) return;
        setInputValue(input, getSettingValue(input.dataset.settingsField));
      });
    } else {
      syncSettingsFieldInputs();
    }
    syncPaymentsSurface();
    syncAvailabilitySurface();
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
