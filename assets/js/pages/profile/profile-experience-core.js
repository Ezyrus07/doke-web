(function () {
  'use strict';

  var Doke = window.Doke || (window.Doke = {});
  var DEFAULT_STALE_TIME = 60000;
  var CACHE_PREFIXES = ['profile:', 'profile-client:', 'profile-professional:', 'profile-owner:'];
  var ROUTES = ['perfil.html', 'perfil-cliente.html', 'perfil-profissional.html', 'meu-perfil.html', 'inicio.html', 'resultados.html'];

  function currentUser() {
    if (Doke.session && typeof Doke.session.getCurrentUser === 'function') {
      return Doke.session.getCurrentUser() || null;
    }
    return null;
  }

  function resolveProfileId(config) {
    var params = new URLSearchParams(window.location.search || '');
    var explicitId = params.get('id') || params.get('userId') || params.get('profile');
    if (explicitId && config.allowExplicitProfileId !== false) return explicitId;

    var boundary = document.querySelector('[data-state-boundary="' + config.boundary + '"]');
    if (boundary && boundary.dataset.profileId) return boundary.dataset.profileId;

    var user = currentUser();
    return user && user.id ? user.id : (config.fallbackProfileId || 'user_001');
  }

  function normalizeProfile(payload) {
    if (!payload) return null;
    if (payload.profile) return payload.profile;
    if (payload.user) return payload.user;
    if (Array.isArray(payload.users)) return payload.users[0] || null;
    if (payload.id || payload.name || payload.username) return payload;
    return null;
  }

  function profileRole(profile) {
    if (!profile) return null;
    var value = profile.role || profile.accountType || profile.profileType;
    return value ? String(value).toLowerCase() : null;
  }

  function invalidateRoutes() {
    if (!Doke.stableShellRouter || typeof Doke.stableShellRouter.invalidate !== 'function') return;
    ROUTES.forEach(function (route) {
      Doke.stableShellRouter.invalidate(route);
    });
  }

  function invalidateAllProfileCaches() {
    var cache = Doke.experience && Doke.experience.cache;
    if (!cache || typeof cache.invalidatePrefix !== 'function') return;
    CACHE_PREFIXES.forEach(function (prefix) {
      cache.invalidatePrefix(prefix);
    });
  }

  function createSurface(config) {
    if (!config || !config.name || !config.boundary || !config.cachePrefix || typeof config.load !== 'function') {
      throw new Error('Invalid profile experience surface configuration.');
    }

    var initialized = false;
    var listenersBound = false;
    var pendingSave = null;

    function getBoundary() {
      return document.querySelector('[data-state-boundary="' + config.boundary + '"]');
    }

    function isCurrentSurface() {
      if (typeof config.isCurrent === 'function') return Boolean(config.isCurrent());
      return Boolean(getBoundary());
    }

    function applySurfaceContract() {
      document.documentElement.dataset.profileRole = config.role;
      document.documentElement.dataset.profileSurface = config.surface;
      if (document.body) {
        document.body.dataset.profileRole = config.role;
        document.body.dataset.profileSurface = config.surface;
      }
    }

    function setState(state, detail) {
      var boundary = getBoundary();
      var busy = state === 'loading' || state === 'refreshing' || state === 'submitting';

      if (boundary) {
        boundary.dataset.viewState = state;
        boundary.setAttribute('aria-busy', busy ? 'true' : 'false');
      }

      if (document.body) {
        document.body.dataset.profileExperienceState = state;
        document.body.dataset[config.stateDataset || 'profileSurfaceState'] = state;
      }

      applySurfaceContract();

      if (Doke.experience && Doke.experience.states && typeof Doke.experience.states.set === 'function') {
        Doke.experience.states.set(boundary || document.body, state, detail || {});
      }
    }

    function getCacheKey(profileId) {
      return config.cachePrefix + String(profileId || 'unknown');
    }

    function validatePayload(payload) {
      var profile = normalizeProfile(payload);
      var role = profileRole(profile);

      if (typeof config.validate === 'function') {
        return config.validate({ payload: payload || {}, profile: profile, role: role });
      }

      return { valid: true, state: 'ready', profile: profile, payload: payload || {} };
    }

    function finalize(payload, source, profileId) {
      var result = validatePayload(payload || {});
      var state = result && result.state ? result.state : (result && result.valid === false ? 'error' : 'ready');
      setState(state, {
        source: source || 'network',
        profileId: profileId,
        reason: result && result.reason ? result.reason : undefined,
        hasProfile: Boolean(result && result.profile)
      });
      return result && Object.prototype.hasOwnProperty.call(result, 'payload') ? result.payload : (payload || {});
    }

    function query(options) {
      options = options || {};
      var profileId = options.profileId || resolveProfileId(config);
      var cacheKey = getCacheKey(profileId);
      var cache = Doke.experience && Doke.experience.cache;

      // Quem desenha a tela é o load(). Numa tela recém-montada, o dado guardado ainda não
      // foi desenhado nela: só está pronta quando a busca terminar.
      var target = getBoundary();
      var unrendered = !target || target.dataset.renderedProfile !== String(profileId);

      function fetcher() {
        return Promise.resolve(config.load(profileId)).then(function (payload) {
          var boundary = getBoundary();
          if (boundary) boundary.dataset.renderedProfile = String(profileId);
          return payload;
        });
      }

      if (!cache || typeof cache.query !== 'function') {
        setState('loading');
        return fetcher().then(function (payload) {
          return finalize(payload, 'direct', profileId);
        }).catch(function (error) {
          setState(navigator.onLine === false ? 'offline' : 'error', { error: error, profileId: profileId });
          throw error;
        });
      }

      var cached = typeof cache.get === 'function' ? cache.get(cacheKey) : null;
      setState(cached && Object.prototype.hasOwnProperty.call(cached, 'data') ? 'refreshing' : 'loading');

      return cache.query({
        key: cacheKey,
        staleTime: Number(config.staleTime || DEFAULT_STALE_TIME),
        keepPreviousData: !unrendered,
        force: Boolean(options.force) || unrendered,
        fetcher: fetcher
      }).then(function (result) {
        var payload = result && Object.prototype.hasOwnProperty.call(result, 'data') ? result.data : result;
        return finalize(payload || {}, result && result.source ? result.source : 'network', profileId);
      }).catch(function (error) {
        setState(navigator.onLine === false ? 'offline' : 'error', { error: error, profileId: profileId });
        throw error;
      });
    }

    function invalidate(profileId, options) {
      options = options || {};
      var domainInvalidation = Doke.experience && Doke.experience.invalidation;
      if (domainInvalidation && typeof domainInvalidation.invalidateDomains === 'function') {
        return domainInvalidation.invalidateDomains(['profiles'], {
          reason: options.reason || 'profile-surface-update'
        });
      }

      var cache = Doke.experience && Doke.experience.cache;
      if (cache) {
        if (profileId && typeof cache.invalidate === 'function') cache.invalidate(getCacheKey(profileId));
        else if (typeof cache.invalidatePrefix === 'function') cache.invalidatePrefix(config.cachePrefix);
      }

      if (options.allProfiles) invalidateAllProfileCaches();
      invalidateRoutes();
      return null;
    }

    function save(options) {
      options = options || {};
      if (config.allowSave !== true) {
        return Promise.reject(new Error('Profile updates are not enabled for this surface.'));
      }
      if (typeof options.updater !== 'function') {
        return Promise.reject(new Error('Profile updater is not implemented for this surface.'));
      }
      if (pendingSave) return pendingSave;

      var profileId = options.profileId || resolveProfileId(config);
      var optimistic = Doke.experience && Doke.experience.optimistic;
      var operation = {
        key: config.cachePrefix + 'update:' + profileId,
        boundary: getBoundary(),
        apply: typeof options.apply === 'function' ? options.apply : undefined,
        request: function () { return options.updater(options.payload || {}, profileId); },
        commit: function (result, snapshot) {
          if (typeof options.commit === 'function') options.commit(result, snapshot);
          invalidate(profileId, { allProfiles: true });
          window.dispatchEvent(new CustomEvent('doke:profile-updated', {
            detail: { profileId: profileId, userId: profileId, source: config.name }
          }));
        },
        rollback: typeof options.rollback === 'function' ? options.rollback : undefined,
        finalState: 'ready'
      };

      if (optimistic && typeof optimistic.mutate === 'function') {
        pendingSave = Promise.resolve(optimistic.mutate(operation)).finally(function () { pendingSave = null; });
        return pendingSave;
      }

      setState('submitting');
      pendingSave = Promise.resolve()
        .then(operation.request)
        .then(function (result) {
          operation.commit(result);
          setState('success');
          return result;
        })
        .catch(function (error) {
          if (operation.rollback) operation.rollback(undefined, error);
          setState(navigator.onLine === false ? 'offline' : 'error', { error: error });
          throw error;
        })
        .finally(function () {
          pendingSave = null;
          var boundary = getBoundary();
          if (boundary && boundary.dataset.viewState !== 'error' && boundary.dataset.viewState !== 'offline') setState('ready');
        });

      return pendingSave;
    }

    function handleInvalidation(event) {
      var detail = event && event.detail ? event.detail : {};
      invalidate(detail.userId || detail.profileId || null, { allProfiles: Boolean(config.invalidateAllOnEvent) });
      if (isCurrentSurface()) query({ force: true }).catch(function () {});
    }

    function bindListeners() {
      if (listenersBound) return;
      listenersBound = true;
      (config.events || ['doke:profile-updated', 'doke:review-created', 'doke:review-updated', 'doke:auth-session-change'])
        .forEach(function (eventName) { window.addEventListener(eventName, handleInvalidation); });
      window.addEventListener('online', function () {
        if (isCurrentSurface()) query({ force: true }).catch(function () {});
      });
    }

    function init() {
      if (!isCurrentSurface()) return Promise.resolve(null);
      var operation;
      if (initialized) {
        operation = query({ force: true });
        operation.catch(function () {});
        return operation;
      }
      initialized = true;
      applySurfaceContract();
      bindListeners();
      setState('loading');
      operation = query();
      operation.catch(function () {});
      return operation;
    }

    var api = Object.freeze({
      init: init,
      query: query,
      save: save,
      invalidate: invalidate,
      resolveProfileId: function () { return resolveProfileId(config); },
      getCacheKey: getCacheKey,
      setState: setState
    });

    return api;
  }

  // As áreas do perfil são âncoras (o CSS mostra a escolhida). Trocar de área não move a tela:
  // o navegador pularia até a seção. E uma área mais curta encolheria a página e puxaria a tela,
  // inclusive depois, quando o conteúdo termina de carregar: por isso a altura fica reservada antes.
  var page = document.documentElement;
  document.addEventListener('click', function (event) {
    var link = event.target && event.target.closest && event.target.closest('a.profile-tabs__item[href^="#"], a[data-profile-area]');
    if (!link || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    var left = window.scrollX;
    var top = window.scrollY;
    page.style.minBlockSize = Math.ceil(top + window.innerHeight + 2) + 'px';
    page.style.scrollBehavior = 'auto';
    window.location.hash = link.getAttribute('href');
    void page.offsetHeight;
    // A área ainda estava escondida: o navegador só pularia até ela depois. Voltar para a mesma
    // posição não conta como movimento; sair 1px e voltar é o que cancela o salto.
    window.scrollTo(left, top + 1);
    window.scrollTo(left, top);
    // A folga só servia para sair 1px: sem ela, um salto atrasado não tem para onde ir.
    page.style.minBlockSize = Math.ceil(top + window.innerHeight) + 'px';
    page.style.scrollBehavior = '';
  });
  document.addEventListener('doke:stable-route-start', function () { page.style.minBlockSize = ''; });

  // No celular, "Mais" abre as outras abas; escolhida uma delas, o botão passa a ter o nome dela.
  function openTabs(tabs, open) {
    tabs.classList.toggle('is-open', open);
    tabs.querySelector('[data-profile-tabs-more]').setAttribute('aria-expanded', String(open));
  }
  function nameMore() {
    document.querySelectorAll('[data-profile-tabs-more]').forEach(function (more) {
      var current = window.location.hash && more.parentElement.querySelector('.profile-tabs__item--extra[href="' + window.location.hash + '"]');
      more.textContent = current ? current.textContent.trim() : 'Mais';
      more.classList.toggle('is-current', Boolean(current));
      openTabs(more.parentElement, false);
    });
  }
  document.addEventListener('click', function (event) {
    var more = event.target && event.target.closest && event.target.closest('[data-profile-tabs-more]');
    if (more) openTabs(more.parentElement, !more.parentElement.classList.contains('is-open'));
  });
  window.addEventListener('hashchange', nameMore);
  nameMore();

  Doke.profileExperienceCore = Object.freeze({
    createSurface: createSurface,
    normalizeProfile: normalizeProfile,
    resolveProfileId: resolveProfileId,
    invalidateAll: function () {
      var domainInvalidation = Doke.experience && Doke.experience.invalidation;
      if (domainInvalidation && typeof domainInvalidation.invalidateDomains === 'function') {
        return domainInvalidation.invalidateDomains(['profiles'], { reason: 'profile-invalidate-all' });
      }
      invalidateAllProfileCaches();
      invalidateRoutes();
      return null;
    }
  });
})();
