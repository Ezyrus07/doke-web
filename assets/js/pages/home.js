function initAccountOnboarding(signal) {
  const overlay = document.querySelector('[data-account-onboarding]');
  const form = overlay?.querySelector('[data-account-onboarding-form]');
  if (!overlay || !form) return;

  const feedback = form.querySelector('[data-account-onboarding-feedback]');
  const submitButton = form.querySelector('[data-account-onboarding-submit]');
  const skipButton = form.querySelector('[data-account-onboarding-skip]');
  const locationResult = form.querySelector('[data-account-onboarding-location]');
  const cityLabel = form.querySelector('[data-account-onboarding-city]');
  const stateLabel = form.querySelector('[data-account-onboarding-state]');
  const postalInput = form.elements.postalCode;
  const title = form.querySelector('[data-account-onboarding-title]');
  const message = form.querySelector('[data-account-onboarding-message]');
  const photoButton = form.querySelector('[data-account-onboarding-photo]');
  const fileInput = form.querySelector('[data-account-onboarding-file]');
  const preview = form.querySelector('[data-account-onboarding-preview]');
  const initial = form.querySelector('[data-account-onboarding-initial]');
  const progress = Array.from(form.querySelectorAll('.account-onboarding__progress span'));
  // Um assunto por tela, como num cadastro de rede social.
  const STEPS = [
    { key: 'local', title: 'Onde você está?', message: 'Digite seu CEP.' },
    { key: 'foto', title: 'Adicione uma foto', message: 'Assim as pessoas reconhecem você.' },
    { key: 'bio', title: 'Fale sobre você', message: 'Uma ou duas frases já bastam.' }
  ];
  let step = 0;
  let profile = {};
  let submitting = false;
  let lookingUp = false;
  let refreshVersion = 0;
  let lookupVersion = 0;

  const postalDigits = (value) => String(value || '').replace(/\D/g, '').slice(0, 8);
  const formatPostalCode = (value) => {
    const digits = postalDigits(value);
    return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
  };

  const setFeedback = (message, tone = '') => {
    if (!feedback) return;
    feedback.textContent = message || '';
    feedback.hidden = !message;
    feedback.dataset.tone = tone;
  };

  const setLocation = (city, state) => {
    const normalizedCity = String(city || '').trim();
    const normalizedState = String(state || '').trim().toUpperCase().slice(0, 2);
    form.elements.city.value = normalizedCity;
    form.elements.state.value = normalizedState;
    if (cityLabel) cityLabel.textContent = normalizedCity;
    if (stateLabel) stateLabel.textContent = normalizedState;
    if (locationResult) locationResult.hidden = !(normalizedCity && normalizedState);
  };

  const clearLocation = () => {
    setLocation('', '');
  };

  // A cidade salva no perfil aparece no cabeçalho enquanto não há endereço cadastrado.
  const rememberCity = (profile) => {
    if (!profile?.city || !profile?.state) return;
    window.localStorage.setItem('doke.profileLocation', `${profile.city}, ${profile.state}`);
    window.Doke?.setHeaderProfileLocation?.(window.Doke.session?.getCurrentUser?.()?.id, profile);
    document.dispatchEvent(new CustomEvent('doke:service-location-change'));
  };

  const submitLabel = () => {
    if (STEPS[step].key === 'bio') return 'Concluir';
    return STEPS[step].key === 'foto' && preview.hidden ? 'Adicionar foto' : 'Continuar';
  };

  const showPhoto = (url) => {
    preview.hidden = !url;
    if (url) preview.src = url;
    initial.hidden = Boolean(url);
    initial.textContent = String(profile.displayName || profile.name || '').trim().charAt(0).toUpperCase();
  };

  const showStep = (index) => {
    step = index;
    title.textContent = STEPS[step].title;
    message.textContent = STEPS[step].message;
    form.querySelectorAll('[data-onboarding-step]').forEach((node) => { node.hidden = node.dataset.onboardingStep !== STEPS[step].key; });
    progress.forEach((bar, position) => bar.classList.toggle('is-done', position <= step));
    submitButton.textContent = submitLabel();
    skipButton.hidden = step === 0;
    setFeedback('', '');
  };

  const setPending = () => {
    overlay.dataset.onboardingVisibility = 'pending';
    overlay.hidden = true;
    overlay.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('has-account-onboarding');
  };

  const setOpen = (open) => {
    const wasHidden = overlay.hidden;
    overlay.dataset.onboardingVisibility = open ? 'open' : 'closed';
    overlay.hidden = !open;
    overlay.setAttribute('aria-hidden', String(!open));
    document.body.classList.toggle('has-account-onboarding', open);
    if (open && wasHidden) window.setTimeout(() => postalInput?.focus(), 30);
  };

  const syncBusyState = () => {
    const busy = submitting || lookingUp;
    [submitButton, skipButton, photoButton].forEach((button) => {
      if (!button) return;
      button.disabled = busy;
      button.setAttribute('aria-busy', String(busy));
    });
    if (postalInput) postalInput.readOnly = submitting;
  };

  const setBusy = (busy) => {
    submitting = busy;
    syncBusyState();
  };

  const setLookupBusy = (busy) => {
    lookingUp = busy;
    syncBusyState();
  };

  const populate = (state) => {
    profile = state?.profile || {};
    const userId = String(state?.user?.id || '');
    if (overlay.dataset.onboardingUserId === userId) return;
    overlay.dataset.onboardingUserId = userId;
    postalInput.value = '';
    setLocation(profile.city || '', profile.state || '');
    form.elements.bio.value = profile.bio || '';
    showPhoto(profile.avatarUrl || '');
    showStep(0);
  };

  const refresh = async () => {
    const service = window.Doke?.services?.onboarding;
    if (!service?.resolveState || submitting) return;
    const version = ++refreshVersion;
    setPending();
    try {
      const state = await service.resolveState();
      if (version !== refreshVersion || signal.aborted) return;
      rememberCity(state.profile);
      if (state.shouldShow) populate(state);
      setOpen(Boolean(state.shouldShow));
    } catch (error) {
      if (version === refreshVersion && !signal.aborted) setOpen(false);
      if (!signal.aborted) console.error('[Doke:onboarding:resolve]', error);
    }
  };

  const lookupPostalCode = async ({ silent = false } = {}) => {
    const cep = postalDigits(postalInput?.value);
    if (cep.length !== 8) {
      clearLocation();
      if (!silent) setFeedback('Digite um CEP válido com 8 números.', 'error');
      postalInput?.focus();
      return false;
    }

    const version = ++lookupVersion;
    setLookupBusy(true);
    if (!silent) setFeedback('Buscando sua cidade...', 'progress');

    try {
      const address = await window.Doke.services.postalCode.lookup(cep);
      if (version !== lookupVersion || signal.aborted) return false;
      postalInput.value = formatPostalCode(cep);
      setLocation(address.city, address.state);
      setFeedback('', '');
      return true;
    } catch (error) {
      if (version !== lookupVersion || signal.aborted) return false;
      clearLocation();
      setFeedback(window.KontratErrorText(error, 'Não foi possível consultar o CEP.'), 'error');
      return false;
    } finally {
      if (version === lookupVersion) setLookupBusy(false);
    }
  };

  const hasLocation = () => Boolean(form.elements.city.value.trim() && form.elements.state.value.trim());

  const complete = async (skipped) => {
    const service = window.Doke?.services?.onboarding;
    if (!service?.complete) {
      setFeedback('Não foi possível concluir agora. Recarregue a página.', 'error');
      return;
    }
    setBusy(true);
    setFeedback('Salvando seu perfil...', 'progress');
    try {
      const saved = await service.complete({
        postalCode: postalDigits(postalInput.value),
        city: form.elements.city.value.trim(),
        state: form.elements.state.value.trim().toUpperCase(),
        bio: skipped ? profile.bio || '' : form.elements.bio.value.trim(),
        interests: profile.interests || []
      });
      rememberCity(saved?.profile);
      window.Doke.services.postalCode.rememberCep(postalInput.value);
      setOpen(false);
      setFeedback('', '');
    } catch (error) {
      setFeedback(window.KontratErrorText(error, 'Não foi possível concluir o perfil.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const savePhoto = async () => {
    const file = fileInput.files?.[0];
    const service = window.Doke?.services?.profile;
    fileInput.value = '';
    if (!file || !service?.prepareLocalImage) return;
    setBusy(true);
    setFeedback('Enviando a foto...', 'progress');
    try {
      const avatarUrl = await service.prepareLocalImage(file);
      await service.updateCurrentProfile({
        avatarUrl,
        name: profile.displayName,
        handle: profile.username,
        city: form.elements.city.value,
        state: form.elements.state.value
      });
      showPhoto(avatarUrl);
      setFeedback('', '');
    } catch (error) {
      setFeedback(window.KontratErrorText(error, 'Não foi possível enviar a foto.'), 'error');
    } finally {
      setBusy(false);
      submitButton.textContent = submitLabel();
    }
  };

  const advance = async () => {
    if (submitting || lookingUp) return;
    if (STEPS[step].key === 'local') {
      if (!hasLocation() && !(await lookupPostalCode())) return;
      showStep(1);
    } else if (STEPS[step].key === 'foto') {
      if (preview.hidden) fileInput.click();
      else showStep(2);
    } else {
      complete(false);
    }
  };

  postalInput?.addEventListener('input', () => {
    postalInput.value = formatPostalCode(postalInput.value);
    clearLocation();
    setFeedback('', '');
    if (postalDigits(postalInput.value).length === 8) lookupPostalCode({ silent: true });
  }, { signal });
  postalInput?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    lookupPostalCode();
  }, { signal });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    advance();
  }, { signal });
  skipButton.addEventListener('click', () => {
    if (STEPS[step].key === 'foto') showStep(2);
    else complete(true);
  }, { signal });
  photoButton.addEventListener('click', () => fileInput.click(), { signal });
  fileInput.addEventListener('change', savePhoto, { signal });
  document.addEventListener('doke:auth-session-change', refresh, { signal });
  document.addEventListener('doke:auth-surface-ready', refresh, { signal });
  refresh();
}

function initProfessionalWelcome(signal) {
  const dialog = document.querySelector('[data-professional-welcome]');
  const onboarding = document.querySelector('[data-account-onboarding]');
  const preloader = document.querySelector('[data-doke-document-preloader]');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  const getUser = () => window.Doke?.session?.getCurrentUser?.();
  let checkedAccount;

  const check = async () => {
    const user = getUser();
    const repository = window.Doke?.repositories?.notifications;
    if (signal.aborted || user?.role !== 'professional' || !user.id || !repository ||
        checkedAccount === user.id || (preloader && !preloader.hidden) ||
        (onboarding && onboarding.dataset.onboardingVisibility !== 'closed')) return;
    checkedAccount = user.id;

    const show = async () => {
      const items = await repository.list({
        currentUser: true, type: 'professional_verification_approved', read: false, dismissed: false
      });
      const approval = items.find((item) => item.userId === user.id && item.remoteId && item.id);
      if (!approval || signal.aborted || getUser()?.id !== user.id || !dialog.isConnected) return;

      dialog.returnValue = '';
      await new Promise((resolve) => {
        dialog.showModal();
        dialog.addEventListener('close', resolve, { once: true });
      });
      if (signal.aborted || getUser()?.id !== user.id) return;
      await repository.markAsRead(approval.id).catch((error) => {
        console.warn('[Doke] Não foi possível registrar a leitura das boas-vindas.', error);
      });
      if (dialog.returnValue === 'publish' && !signal.aborted && getUser()?.id === user.id) {
        if (typeof window.DokeNavigate === 'function') await window.DokeNavigate('anunciar-servico.html');
        else window.location.assign('anunciar-servico.html');
      }
    };
    try {
      if (navigator.locks?.request) {
        await navigator.locks.request('doke-professional-welcome:' + user.id, { ifAvailable: true },
          (lock) => lock ? show() : undefined);
      } else await show();
    } catch (error) {
      console.warn('[Doke] Não foi possível concluir as boas-vindas profissionais.', error);
    }
  };

  const observer = new MutationObserver(check);
  if (onboarding) observer.observe(onboarding, { attributes: true, attributeFilter: ['data-onboarding-visibility'] });
  if (preloader) observer.observe(preloader, { attributes: true, attributeFilter: ['hidden'] });
  for (const event of ['DOMContentLoaded', 'doke:auth-surface-ready', 'doke:auth-session-change', 'doke:page-bootstrap-ready']) {
    document.addEventListener(event, check, { signal });
  }
  signal.addEventListener('abort', () => {
    observer.disconnect();
    if (dialog.open) dialog.close();
  }, { once: true });
  check();
}

window.DokeInitHome = function DokeInitHome() {
const routeController = new AbortController();
window.DokeHomeCleanup?.();
window.DokeHomeCleanup = () => {
  document.body.classList.remove("home-search-overlay-active");
  document.body.classList.remove("home-search-has-query");
  document.body.classList.remove("home-mobile-filters-open");
  document.body.classList.remove("mobile-home-drawer-open");
  document.body.classList.remove("worker-preview-open");
  document.body.classList.remove("before-after-preview-open");
  routeController.abort();
};
const { signal } = routeController;
initAccountOnboarding(signal);
initProfessionalWelcome(signal);
/* Home page interactions: filters, location, tabs and rails. */
const searchData = window.DokeSearchData || {};
const locationOptions = searchData.locationOptions || { statés: [], citiesByStaté: {}, neighborhoodsByCity: {} };
const moreFiltersToggles = document.querySelectorAll("[data-more-filters-toggle]");
const moreFiltersPanel = document.querySelector("[data-more-filters-panel]");
const moreFiltersCloseButtons = document.querySelectorAll("[data-more-filters-close]");
const moreFiltersApply = document.querySelector("[data-more-filters-apply]");
const moreFiltersTabsHost = document.querySelector("[data-more-filters-tabs-host]");
const moreFiltersSearchHost = document.querySelector("[data-more-filters-search-host]");
const moreFiltersNavButtons = document.querySelectorAll("[data-more-filters-nav]");
const moreFiltersSections = document.querySelectorAll("[data-more-filters-section]");
const mobileMoreFiltersMedia = window.matchMedia("(max-width: 760px)");
const leadingHeroFiltersButton = document.querySelector(".home-search-hero__leading-filter");
const homeStatéSelect = document.querySelector("[data-home-staté-select]");
const homeCitySelect = document.querySelector("[data-home-city-select]");
const homeNeighborhoodSelect = document.querySelector("[data-home-neighborhood-select]");
const homeCepFillButton = document.querySelector("[data-home-cep-fill]");










const orderFeedback = document.querySelector("[data-order-feedback]");
const orderFeedbackLoading = document.querySelector("[data-order-feedback-loading]");
const orderFeedbackSuccess = document.querySelector("[data-order-feedback-success]");
const orderFeedbackClose = document.querySelector("[data-order-feedback-close]");
const orderFeedbackProvider = document.querySelector("[data-order-feedback-provider]");
const orderFeedbackLocation = document.querySelector("[data-order-feedback-location]");
const orderFeedbackUrgency = document.querySelector("[data-order-feedback-urgency]");
const uiSelectApi = window.DokeUiSelect;

const initMobileHomeDrawer = window.DokeHomeDrawer?.create({ signal }) || (() => {});
const initHomeSearch = window.DokeHomeSearch?.create({ signal }) || (() => {});
const initHomeWorkers = window.DokeHomeWorkers?.create({ signal }) || (() => {});
const initHomeRailScroll = window.DokeHomeRailScroll?.create({ signal }) || (() => {});


const sideMeta = document.querySelector(".home-side-meta");
const sideMetaSearchButton = document.querySelector(".home-side-meta__search");
const sideMetaSearchInput = document.querySelector(".home-side-meta__search-input");
const homeProfileMenuToggle = document.querySelector("[data-home-profile-menu-toggle]");
const homeAccountMenuToggle = document.querySelector("[data-home-account-menu-toggle]");
const homeProfileMenu = document.querySelector("[data-home-profile-menu]");
const homeAccountMenu = document.querySelector("[data-home-account-menu]");
const desktopLocationTrigger = document.querySelector(".home-side-meta__location");
const locationTriggers = [
  ...document.querySelectorAll(".home-side-meta__location, .mobile-header-location[data-location-trigger], .home-mobile-hero__location[data-location-trigger]")
].filter(Boolean);
const locationMenu = document.querySelector("[data-home-location-menu]");
const locationMenuContent = document.querySelector("[data-home-location-content]");
const locationMenuAdd = document.querySelector("[data-home-location-add]");
const locationMenuFooter = document.querySelector("[data-home-location-footer]");
const addressModal = document.querySelector("[data-home-address-modal]");
const addressForm = document.querySelector("[data-home-address-form]");
const addressCloseButtons = document.querySelectorAll("[data-home-address-close]");
const defaultServiceLocationKey = "doke.defaultServiceLocation";
const savedServiceLocationsKey = "doke.savedServiceLocations";
let activeLocationTrigger = null;
let lockedLocationScrollY = 0;
let lockedLocationAnchor = null;

if (sideMeta && sideMetaSearchButton && sideMetaSearchInput) {
  const closeSideMetaSearch = () => sideMeta.classList.remove("is-search-open");
  sideMetaSearchButton.addEventListener("click", (event) => {
    event.preventDefault();
    const willOpen = !sideMeta.classList.contains("is-search-open");
    sideMeta.classList.toggle("is-search-open", willOpen);
    if (willOpen) {
      window.requestAnimationFrame(() => sideMetaSearchInput.focus());
    }
  }, { signal });

  document.addEventListener("click", (event) => {
    if (!sideMeta.contains(event.target)) {
      closeSideMetaSearch();
    }
  }, { signal });

  sideMetaSearchInput.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeSideMetaSearch();
      sideMetaSearchButton.focus();
    }
  }, { signal });
}

const closeHomeProfileMenus = () => {
  homeProfileMenu && (homeProfileMenu.hidden = true);
  homeAccountMenu && (homeAccountMenu.hidden = true);
  homeProfileMenuToggle?.setAttribute("aria-expanded", "false");
  homeAccountMenuToggle?.setAttribute("aria-expanded", "false");
};

const toggleHomeProfileMenu = (menu, toggle) => {
  if (!menu || !toggle) return;
  const shouldOpen = menu.hidden;
  closeHomeProfileMenus();
  menu.hidden = !shouldOpen;
  toggle.setAttribute("aria-expanded", shouldOpen ? "true" : "false");
};

homeProfileMenuToggle?.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  toggleHomeProfileMenu(homeProfileMenu, homeProfileMenuToggle);
}, { signal });

homeAccountMenuToggle?.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  toggleHomeProfileMenu(homeAccountMenu, homeAccountMenuToggle);
}, { signal });

homeProfileMenu?.addEventListener("click", (event) => {
  event.stopPropagation();
}, { signal });

homeAccountMenu?.addEventListener("click", (event) => {
  event.stopPropagation();
}, { signal });

const readSavedLocations = () => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(savedServiceLocationsKey) || "[]");
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item === "object") : [];
  } catch {
    return [];
  }
};

const readDefaultLocation = () => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(defaultServiceLocationKey) || "null");
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};

const persistSavedLocations = (items) => {
  window.localStorage.setItem(savedServiceLocationsKey, JSON.stringify(items));
};

const persistDefaultLocation = (item) => {
  if (!item) {
    window.localStorage.removeItem(defaultServiceLocationKey);
    return;
  }

  window.localStorage.setItem(defaultServiceLocationKey, JSON.stringify(item));
};

const buildLocationId = (item) => [
  item.titulo,
  item.rua,
  item.numero,
  item.bairro,
  item.cidade,
  item.uf
].map((value) => String(value || "").trim().toLowerCase()).join("|");

const normalizeLocation = (item = {}) => ({
  id: item.id || buildLocationId(item),
  titulo: String(item.titulo || "").trim(),
  cep: String(item.cep || "").trim(),
  rua: String(item.rua || "").trim(),
  numero: String(item.numero || "").trim(),
  bairro: String(item.bairro || "").trim(),
  cidade: String(item.cidade || "").trim(),
  uf: String(item.uf || "").trim().toUpperCase(),
  complemento: String(item.complemento || "").trim(),
  referencia: String(item.referencia || "").trim()
});

const ensureLocationCollection = () => {
  const savedLocations = readSavedLocations().map(normalizeLocation);
  const defaultLocation = readDefaultLocation();
  if (!defaultLocation) {
    persistSavedLocations(savedLocations);
    return savedLocations;
  }

  const normalizedDefault = normalizeLocation(defaultLocation);
  const hasDefault = savedLocations.some((item) => item.id === normalizedDefault.id);
  const nextLocations = hasDefault ? savedLocations : [normalizedDefault, ...savedLocations];
  persistSavedLocations(nextLocations);
  return nextLocations;
};

const formatLocationSummary = (item) => {
  if (!item) return "";
  return [item.rua && item.numero ? `${item.rua}, ${item.numero}` : item.rua, item.bairro, item.cidade, item.uf]
    .filter(Boolean)
    .join(" · ");
};

const formatLocationTriggerValue = (item) => {
  if (!item) return "";
  if (item.cidade && item.uf) return `${item.cidade}, ${item.uf}`;
  return item.titulo || item.rua || "";
};

const syncTopbarLocationValues = () => window.Doke?.syncHeaderLocation?.();

const closeLocationMenu = () => {
  if (!locationMenu) return;
  locationMenu.hidden = true;
  locationTriggers.forEach((trigger) => trigger.setAttribute("aria-expanded", "false"));
  activeLocationTrigger = null;
};

const renderLocationMenu = () => {
  if (!locationMenuContent) return;
  const savedLocations = ensureLocationCollection();
  const defaultLocation = readDefaultLocation();
  if (locationMenuFooter) {
    locationMenuFooter.hidden = savedLocations.length === 0;
  }

  if (!savedLocations.length) {
    locationMenuContent.innerHTML = `
      <div class="home-location-popover__empty">
        <strong>Nenhum endereço cadastrado</strong>
        <p>Adicione um endereço para reutilizar nesta home e nos próximos fluxos.</p>
      </div>
    `;
    return;
  }

  locationMenuContent.innerHTML = "";
  savedLocations.forEach((item) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "home-location-option doke-chat-menu__item";
    if (defaultLocation && normalizeLocation(defaultLocation).id === item.id) {
      button.classList.add("is-active");
    }
    button.dataset.locationId = item.id;
    button.innerHTML = `
      <span class="home-location-option__text">
        <strong></strong>
        <span></span>
      </span>
      <span class="home-location-option__check" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M5 12.5 9.2 17 19 7.5"></path></svg>
      </span>
    `;
    button.querySelector("strong").textContent = item.titulo || formatLocationTriggerValue(item);
    button.querySelector("strong + span").textContent = formatLocationSummary(item);
    locationMenuContent.appendChild(button);
  });
};

const positionLocationMenu = (trigger) => {
  if (!locationMenu || !trigger) return;
  // No celular quem recebe o toque é o botão do topo do aparelho; o do computador está escondido.
  const anchor = trigger.getClientRects().length ? trigger : document.querySelector("[data-shell-location]") || trigger;
  const rect = anchor.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const menuWidth = Math.min(360, Math.max(280, rect.width));
  const left = Math.min(
    Math.max(16, rect.left),
    Math.max(16, viewportWidth - menuWidth - 16)
  );

  locationMenu.style.setProperty("--home-location-popover-top", `${rect.bottom + 12}px`);
  locationMenu.style.setProperty("--home-location-popover-left", `${left}px`);
  locationMenu.style.setProperty("--home-location-popover-width", `${menuWidth}px`);
};

const openLocationMenu = (trigger) => {
  if (!locationMenu || !trigger) return;
  if (!ensureLocationCollection().length) {
    openAddressModal();
    return;
  }
  activeLocationTrigger = trigger;
  renderLocationMenu();
  positionLocationMenu(trigger);
  locationMenu.hidden = false;
  locationTriggers.forEach((item) => item.setAttribute("aria-expanded", item === trigger ? "true" : "false"));
};

const lockAddressViewport = () => {
  lockedLocationScrollY = window.scrollY || window.pageYOffset || 0;
  lockedLocationAnchor = activeLocationTrigger ? {
    node: activeLocationTrigger,
    top: activeLocationTrigger.getBoundingClientRect().top
  } : null;
  document.body.style.top = `-${lockedLocationScrollY}px`;
  document.body.classList.add("home-address-modal-open");
};

const unlockAddressViewport = () => {
  const top = document.body.style.top;
  document.body.classList.remove("home-address-modal-open");
  document.body.style.top = "";
  const nextScrollY = top ? Math.abs(parseInt(top, 10)) || lockedLocationScrollY : lockedLocationScrollY;
  const restore = () => window.scrollTo({ top: nextScrollY, behavior: "auto" });
  const restoreAnchor = () => {
    if (!lockedLocationAnchor?.node?.isConnected) return;
    const currentTop = lockedLocationAnchor.node.getBoundingClientRect().top;
    window.scrollTo({ top: Math.max(0, window.scrollY + currentTop - lockedLocationAnchor.top), behavior: "auto" });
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
    lockedLocationAnchor = null;
  }, 420);
};

const openAddressModal = () => {
  if (!addressModal || !addressForm) return;
  addressForm.reset();
  const cityField = addressForm.elements.namedItem("cidade");
  const ufField = addressForm.elements.namedItem("uf");
  const defaultCheckbox = addressForm.elements.namedItem("padrao");
  // A cidade que o topo mostra já vem preenchida; falta só o resto do endereço.
  const shown = document.querySelector("[data-topbar-location-value]")?.textContent.trim().match(/^(.+), ([A-Z]{2})$/);
  if (cityField) cityField.value = shown?.[1] || "";
  if (ufField) ufField.value = shown?.[2] || "";
  if (defaultCheckbox && "checked" in defaultCheckbox) defaultCheckbox.checked = !readDefaultLocation();
  lockAddressViewport();
  addressModal.showModal();
  window.requestAnimationFrame(() => {
    const firstInput = addressForm.querySelector("input:not([type='checkbox'])");
    firstInput?.focus();
  });
};

const closeAddressModal = () => {
  addressModal?.close();
};

const saveLocation = (item, makeDefault = false) => {
  const normalized = normalizeLocation(item);
  const savedLocations = ensureLocationCollection().filter((location) => location.id !== normalized.id);
  const nextLocations = [normalized, ...savedLocations];
  persistSavedLocations(nextLocations);
  if (makeDefault || !readDefaultLocation()) {
    persistDefaultLocation(normalized);
  }
  syncTopbarLocationValues();
  renderLocationMenu();
};

const activatéLocationById = (locationId) => {
  const selected = ensureLocationCollection().find((item) => item.id === locationId);
  if (!selected) return;
  persistDefaultLocation(selected);
  syncTopbarLocationValues();
  renderLocationMenu();
  closeLocationMenu();
};

syncTopbarLocationValues();
ensureLocationCollection();
// Quem já salvou o endereço na conta não precisa cadastrar de novo no topo.
const useAccountAddress = () => {
  if (readDefaultLocation()) return;
  window.Doke?.services?.postalCode?.accountAddress?.().then((address) => {
    if (!address || readDefaultLocation()) return;
    saveLocation({
      titulo: "Endereço salvo", cep: address.postalCode, rua: address.street, numero: address.number,
      bairro: address.district, cidade: address.city, uf: address.state, complemento: address.complement
    }, true);
  });
};
// A tela pode começar antes dos serviços adiados: neste caso, espera a página terminar de ler.
if (window.Doke?.services?.postalCode) useAccountAddress();
else document.addEventListener("DOMContentLoaded", useAccountAddress, { once: true });

desktopLocationTrigger?.setAttribute("data-location-trigger", "");

locationTriggers.forEach((trigger) => {
  trigger.setAttribute("aria-expanded", "false");
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (locationMenu && !locationMenu.hidden && activeLocationTrigger === trigger) {
      closeLocationMenu();
      return;
    }
    openLocationMenu(trigger);
  }, { signal });
});

locationMenuAdd?.addEventListener("click", () => {
  closeLocationMenu();
  openAddressModal();
}, { signal });

locationMenuContent?.addEventListener("click", (event) => {
  event.stopPropagation();
  const locationOption = event.target.closest("[data-location-id]");
  if (!locationOption) return;
  activatéLocationById(locationOption.dataset.locationId || "");
}, { signal });

locationMenu?.addEventListener("click", (event) => {
  event.stopPropagation();
}, { signal });

addressCloseButtons.forEach((button) => {
  button.addEventListener("click", closeAddressModal, { signal });
});

addressModal?.addEventListener("click", (event) => {
  const dialog = addressModal.querySelector(".doke-system-dialog__surface");
  if (dialog && !dialog.contains(event.target)) {
    closeAddressModal();
  }
}, { signal });

addressModal?.addEventListener("close", unlockAddressViewport, { signal });

addressForm?.elements.namedItem("cep")?.addEventListener("input", (event) => {
  const input = event.target;
  const cep = input.value.replace(/\D/g, "");
  if (cep.length !== 8) return;
  window.Doke.services.postalCode.lookup(cep).then((address) => {
    if (input.value.replace(/\D/g, "") !== cep) return;
    const names = { rua: address.street, bairro: address.neighborhood, cidade: address.city, uf: address.state };
    Object.entries(names).forEach(([name, value]) => {
      const field = addressForm.elements.namedItem(name);
      if (field && value) field.value = value;
    });
  }).catch(() => {});
}, { signal });

addressForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!addressForm.reportValidity()) return;
  const data = new FormData(addressForm);
  const nextLocation = {
    titulo: data.get("titulo"),
    cep: data.get("cep"),
    rua: data.get("rua"),
    numero: data.get("numero"),
    bairro: data.get("bairro"),
    cidade: data.get("cidade"),
    uf: data.get("uf"),
    complemento: data.get("complemento"),
    referencia: data.get("referencia")
  };
  saveLocation(nextLocation, Boolean(data.get("padrao")));
  closeAddressModal();
});

document.addEventListener("click", (event) => {
  if (event.target.closest(".home-side-meta__profile-wrap")) return;
  if (event.target.closest(".home-side-meta__location, .mobile-header-location, [data-shell-location], [data-home-location-menu]")) return;
  closeLocationMenu();
  closeHomeProfileMenus();
}, { signal });

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeLocationMenu();
    closeHomeProfileMenus();
  }
}, { signal });

window.addEventListener("resize", () => {
  if (activeLocationTrigger && locationMenu && !locationMenu.hidden) {
    positionLocationMenu(activeLocationTrigger);
  }
}, { signal });

window.addEventListener("scroll", () => {
  if (activeLocationTrigger && locationMenu && !locationMenu.hidden) {
    positionLocationMenu(activeLocationTrigger);
  }
}, { signal, passive: true });

const enhanceHomeSelects = () => {
  uiSelectApi?.enhanceAll(document);
};

const fillSelectOptions = (select, items, placeholder) => {
  if (!select) return;
  const currentValue = select.value;
  select.innerHTML = "";

  const defaultOption = document.createElement("option");
  defaultOption.value = "";
  defaultOption.textContent = placeholder;
  select.appendChild(defaultOption);

  items.forEach((item) => {
    const option = document.createElement("option");
    option.value = item;
    option.textContent = item;
    select.appendChild(option);
  });

  if (items.includes(currentValue)) {
    select.value = currentValue;
  }

  uiSelectApi?.refresh(select);
};

const ensureSelectValue = (select, value) => {
  if (!select || !value) return;
  const hasOption = [...select.options].some((option) => option.value === value);

  if (!hasOption) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    select.appendChild(option);
  }

  select.value = value;
  uiSelectApi?.refresh(select);
};

const extendLocationOptions = ({ staté = "", city = "", neighborhood = "" } = {}) => {
  if (staté && !locationOptions.statés.includes(staté)) {
    locationOptions.statés = [...locationOptions.statés, staté].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }

  if (staté && city) {
    const existingCities = Array.isArray(locationOptions.citiesByStaté[staté])
      ? locationOptions.citiesByStaté[staté]
      : [];

    if (!existingCities.includes(city)) {
      locationOptions.citiesByStaté[staté] = [...existingCities, city]
        .sort((a, b) => a.localeCompare(b, "pt-BR"));
    }
  }

  if (city && neighborhood) {
    const existingNeighborhoods = Array.isArray(locationOptions.neighborhoodsByCity[city])
      ? locationOptions.neighborhoodsByCity[city]
      : [];

    if (!existingNeighborhoods.includes(neighborhood)) {
      locationOptions.neighborhoodsByCity[city] = [...existingNeighborhoods, neighborhood]
        .sort((a, b) => a.localeCompare(b, "pt-BR"));
    }
  }
};

const syncHomeLocationSelects = (source = "staté") => {
  const selectedStaté = homeStatéSelect?.value || "";
  const cities = selectedStaté ? (locationOptions.citiesByStaté[selectedStaté] || []) : [];
  fillSelectOptions(homeCitySelect, cities, "Qualquer cidade");
  if (selectedStaté) {
    searchData.loadCities?.(selectedStaté).then((list) => {
      if (homeStatéSelect.value === selectedStaté) fillSelectOptions(homeCitySelect, list, "Qualquer cidade");
    });
  }

  if (source === "staté" && homeCitySelect) {
    homeCitySelect.value = "";
    uiSelectApi?.refresh(homeCitySelect);
  }

  const selectedCity = homeCitySelect?.value || "";
  const neighborhoods = selectedCity ? (locationOptions.neighborhoodsByCity[selectedCity] || []) : [];
  fillSelectOptions(homeNeighborhoodSelect, neighborhoods, "Qualquer bairro");
  if (selectedStaté && selectedCity) {
    searchData.loadNeighborhoods?.(selectedStaté, selectedCity).then((list) => {
      if (homeStatéSelect.value === selectedStaté && homeCitySelect.value === selectedCity) {
        fillSelectOptions(homeNeighborhoodSelect, list, "Qualquer bairro");
      }
    });
  }

  if ((source === "staté" || source === "city") && homeNeighborhoodSelect) {
    homeNeighborhoodSelect.value = "";
    uiSelectApi?.refresh(homeNeighborhoodSelect);
  }
};

const bootstrapHomeLocationSelects = () => {
  fillSelectOptions(homeStatéSelect, locationOptions.statés || [], "Qualquer estado");
  syncHomeLocationSelects();
};

const fetchCepData = async (cleanCep, lookupSignal) => {

  const response = await fetch(`https://viacep.com.br/ws/${cleanCep}/json/`, { signal: lookupSignal });
  if (!response.ok) return null;

  const data = await response.json();
  if (data.erro) return null;

  return {
    staté: data.uf || "",
    city: data.localidade || "",
    neighborhood: data.bairro || ""
  };
};

const applyHomeCepPreset = async (event) => {
  const result = await window.DokeCepDialog?.open({
    trigger: event.currentTarget,
    signal,
    lookup: fetchCepData
  });
  if (!result || signal.aborted) return;
  const cepData = result.address;

  extendLocationOptions(cepData);
  bootstrapHomeLocationSelects();
  ensureSelectValue(homeStatéSelect, cepData.staté);
  fillSelectOptions(homeCitySelect, locationOptions.citiesByStaté[cepData.staté] || [], "Qualquer cidade");
  ensureSelectValue(homeCitySelect, cepData.city);
  fillSelectOptions(homeNeighborhoodSelect, locationOptions.neighborhoodsByCity[cepData.city] || [], "Qualquer bairro");
  ensureSelectValue(homeNeighborhoodSelect, cepData.neighborhood);
};

enhanceHomeSelects();
bootstrapHomeLocationSelects();

homeStatéSelect?.addEventListener("change", () => {
  syncHomeLocationSelects("staté");
});

homeCitySelect?.addEventListener("change", () => {
  syncHomeLocationSelects("city");
});

homeCepFillButton?.addEventListener("click", applyHomeCepPreset, { signal });

document.querySelectorAll("[data-chip-group]").forEach((group) => {
  group.addEventListener("click", (event) => {
    const chip = event.target.closest(".chip, .filter-chip");
    if (!chip || chip.dataset.locked === "true") return;

    if (group.dataset.mode === "single") {
      group.querySelectorAll(".chip").forEach((item) => item.classList.remove("is-active"));
      chip.classList.add("is-active");
      return;
    }

    chip.classList.toggle("is-active");
  });
});

document.querySelectorAll(".mini-tabs").forEach((group) => {
  group.addEventListener("click", (event) => {
    const tab = event.target.closest(".mini-tab");
    if (!tab) return;

    group.querySelectorAll(".mini-tab").forEach((item) => {
      item.classList.remove("is-active");
      item.setAttribute("aria-pressed", "false");
    });

    tab.classList.add("is-active");
    tab.setAttribute("aria-pressed", "true");
  }, { signal });
});

document.querySelectorAll(".search-dropdown__refine-chips").forEach((group) => {
  group.addEventListener("click", (event) => {
    const chip = event.target.closest(".search-refine-chip");
    if (!chip) return;
    chip.classList.toggle("is-active");
    chip.setAttribute("aria-pressed", chip.classList.contains("is-active") ? "true" : "false");
  }, { signal });
});

document.querySelectorAll(".service-card__favorite, .doke-ad-card__favorite").forEach((button) => {
  button.setAttribute("aria-pressed", "false");
  button.addEventListener("click", (event) => {
    event.preventDefault();
    const isActive = button.classList.toggle("is-active");
    button.setAttribute("aria-pressed", isActive ? "true" : "false");
    button.setAttribute("aria-label", isActive ? "Remover anúncio dos salvos" : "Salvar anúncio");
  }, { signal });
});

const homeFiltersApi = window.DokeHomeFilters?.create({
  signal,
  toggles: moreFiltersToggles,
  panel: moreFiltersPanel,
  closeButtons: moreFiltersCloseButtons,
  applyButton: moreFiltersApply,
  tabsHost: moreFiltersTabsHost,
  searchHost: moreFiltersSearchHost,
  navButtons: moreFiltersNavButtons,
  sections: moreFiltersSections,
  mobileMedia: mobileMoreFiltersMedia,
  leadingButton: leadingHeroFiltersButton
}) || {
  open: () => {},
  close: () => {},
  setSection: () => {},
  mountPanel: () => {}
};

const setMoreFiltersSection = homeFiltersApi.setSection;
const mountMoreFiltersPanel = homeFiltersApi.mountPanel;
const openMoreFilters = (source = "tabs") => {
  if (source === "search-dropdown" || source === "hero-field") {
    document.dispatchEvent(new CustomEvent("doke:home-search-close"));
  }
  homeFiltersApi.open(source);
};
const closeMoreFilters = homeFiltersApi.close;

const initMoreServicesProgressiveReveal = () => {
  const grid = document.querySelector("[data-more-services-grid]");
  if (!grid || window.DokeHomeMoreServicesSurfaceBinding?.grid === grid) return;

  const previousController = grid.__dokeProgressiveRevealController;
  previousController?.abort?.();
  const revealController = new AbortController();
  grid.__dokeProgressiveRevealController = revealController;
  const revealSignal = revealController.signal;
  const cards = Array.from(grid.querySelectorAll(":scope > .doke-ad-card"));
  const loadHost = document.querySelector("[data-more-services-load-host]");
  const loadButton = document.querySelector("[data-more-services-load]");
  const viewAllLink = document.querySelector("[data-more-services-view-all]");
  const initialLimit = Number.parseInt(grid.dataset.moreServicesLimit || "6", 10);
  const step = Number.parseInt(grid.dataset.moreServicesStep || "3", 10);
  let visibleCount = Number.isFinite(initialLimit) ? initialLimit : 6;

  const syncCards = () => {
    cards.forEach((card, index) => {
      card.hidden = index >= visibleCount;
    });

    const hasHiddenCards = visibleCount < cards.length;
    if (loadHost) loadHost.hidden = !hasHiddenCards;
    if (loadButton) loadButton.hidden = !hasHiddenCards;
    if (viewAllLink) viewAllLink.hidden = hasHiddenCards || cards.length <= initialLimit;
  };

  loadButton?.addEventListener("click", () => {
    visibleCount = Math.min(cards.length, visibleCount + step);
    syncCards();
  }, { signal: revealSignal });

  syncCards();
};

document.addEventListener("doke:home-services-rendered", initMoreServicesProgressiveReveal, { signal });

const closeOrderFeedback = () => {
  if (!orderFeedback) return;
  orderFeedback.hidden = true;
  document.body.classList.remove("order-feedback-active");
  if (orderFeedbackLoading) orderFeedbackLoading.hidden = true;
  if (orderFeedbackSuccess) orderFeedbackSuccess.hidden = true;
};

const openOrderFeedback = (payload) => {
  if (!orderFeedback || !payload) return;
  if (orderFeedbackProvider) orderFeedbackProvider.textContent = payload.provider || "Profissional";
  if (orderFeedbackLocation) orderFeedbackLocation.textContent = payload.locationTitle || payload.location || "Endereço salvo";
  if (orderFeedbackUrgency) orderFeedbackUrgency.textContent = payload.urgency || "Sem pressa";

  orderFeedback.hidden = false;
  document.body.classList.add("order-feedback-active");
  if (orderFeedbackSuccess) orderFeedbackSuccess.hidden = true;
  if (orderFeedbackLoading) orderFeedbackLoading.hidden = false;

  window.setTimeout(() => {
    if (orderFeedbackLoading) orderFeedbackLoading.hidden = true;
    if (orderFeedbackSuccess) orderFeedbackSuccess.hidden = false;
  }, 1250);
};

orderFeedbackClose?.addEventListener("click", closeOrderFeedback);

initMobileHomeDrawer();
initHomeSearch();
initHomeWorkers();
initHomeRailScroll();
Promise.resolve(window.Doke?.homePublicServices?.init?.()).finally(initMoreServicesProgressiveReveal);

try {
  const shouldShowOrderFeedback = new URLSearchParams(window.location.search).get("quote") === "sent";
  const storedOrderFeedback = window.sessionStorage.getItem("doke.quoteOverlay");
  if (shouldShowOrderFeedback && storedOrderFeedback) {
    const payload = JSON.parse(storedOrderFeedback);
    window.sessionStorage.removeItem("doke.quoteOverlay");
    openOrderFeedback(payload);
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.delete("quote");
    window.history.replaceState({}, "", nextUrl.toString());
  }
} catch {}

};

// Initialized by assets/js/core/app.js on direct load and by stable-shell-router on route swaps.
