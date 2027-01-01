(function () {
  'use strict';

  var Doke = window.Doke || (window.Doke = {});
  if (!Doke.profileExperienceCore) return;

  var publicProfileInitialized = false;
  var publicProfileHydrationBoundary = null;
  var publicProfileHydration = null;

  function clean(value) {
    return String(value == null ? '' : value).trim();
  }

  function initials(value) {
    var parts = clean(value).split(/\s+/).filter(Boolean).slice(0, 2);
    return parts.map(function (part) { return part.charAt(0).toUpperCase(); }).join('') || 'K';
  }

  function setText(selector, value, fallback) {
    var node = document.querySelector(selector);
    if (node) node.textContent = clean(value) || fallback || '';
  }

  function renderMedia(profile, name, prepared) {
    var media = Doke.profileMediaReadiness;
    var avatarImage = document.querySelector('[data-public-professional-avatar-image]');
    var avatarInitials = document.querySelector('[data-public-professional-avatar-initials]');
    if (avatarInitials) {
      // Iniciais do nome real; só aparecem quando não há foto (a mídia esconde este nó quando a foto carrega).
      avatarInitials.textContent = String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(function (part) { return part.charAt(0).toUpperCase(); }).join('');
      avatarInitials.hidden = false;
    }
    var coverImage = document.querySelector('[data-public-professional-cover-image]');
    var coverMark = document.querySelector('.profile-hero__cover-mark');
    if (!media || typeof media.commit !== 'function') return Promise.resolve();
    return media.commit({
      prepared: prepared,
      avatarUrl: profile && profile.avatarUrl,
      coverUrl: profile && profile.coverUrl,
      avatarImage: avatarImage,
      avatarFallback: avatarInitials,
      coverImage: coverImage,
      coverFallback: coverMark,
      avatarAlt: 'Foto de ' + name,
      coverAlt: 'Capa do perfil de ' + name
    });
  }

  // Trabalhos vem do banco; Seguidores e Seguindo são preenchidos pelo botão Seguir.
  function renderStats(stats) {
    var jobs = document.querySelector('[data-public-stat="jobs"] dd');
    if (jobs) jobs.textContent = String(stats && typeof stats.completedOrders === 'number' ? stats.completedOrders : 0);
  }

  // Usa o primeiro anúncio ativo que aceita orçamento; sem anúncio, avisa em vez de abrir um formulário vazio.
  function openQuoteModal(trigger, services) {
    var service = services.filter(function (item) {
      return item && item.id && String(item.status || 'active').toLowerCase() === 'active' && item.quoteMode !== 'disabled';
    })[0];
    if (!service) {
      if (window.DokeToast && window.DokeToast.error) window.DokeToast.error('Este profissional ainda não tem anúncio disponível para orçamento.');
      return;
    }
    if (!window.KontratBudgetModal || typeof window.KontratBudgetModal.open !== 'function') {
      if (window.DokeToast && window.DokeToast.error) window.DokeToast.error('Formulário indisponível. Tente novamente.');
      return;
    }
    trigger.dataset.budgetServiceId = String(service.id);
    window.KontratBudgetModal.open(trigger, service).catch(function (error) {
      if (window.DokeToast && window.DokeToast.error) window.DokeToast.error(window.KontratErrorText(error, 'Não foi possível abrir o orçamento.'));
    });
  }

  // Só mostra o que o profissional informou; nada de dados de exemplo.
  function renderFacts(fields) {
    var card = document.querySelector('[data-public-professional-facts]');
    if (!card) return;
    var any = false;
    ['mainCategory', 'specialties', 'serviceRegion', 'experienceYears'].forEach(function (key) {
      var row = card.querySelector('[data-public-fact="' + key + '"]');
      if (!row) return;
      var value = clean(fields && fields[key]);
      row.hidden = !value;
      if (value) { row.querySelector('dd').textContent = value; any = true; }
    });
    card.hidden = !any;
  }

  function render(payload, prepared) {
    payload = payload || {};
    var profile = payload.profile || {};
    var professionalProfile = payload.professionalProfile || {};
    var fields = professionalProfile.payload || {};
    var name = clean(profile.name) || 'Perfil profissional';
    var handle = clean(profile.handle);
    var place = [clean(profile.city), clean(profile.state)].filter(Boolean).join(', ');

    var username = handle.replace(/^@+/, '');
    if (username) setText('[data-public-professional-name]', '@' + username);
    else if (Doke.profilePresentation && typeof Doke.profilePresentation.setDisplayName === 'function') {
      Doke.profilePresentation.setDisplayName('[data-public-professional-name]', name, 'Perfil profissional');
    } else {
      setText('[data-public-professional-name]', name);
    }
    setText('[data-public-professional-meta]', [username ? Doke.profilePresentation.shortName(name) : '', place].filter(Boolean).join(' · '), 'Perfil profissional ativo');
    setText('[data-public-professional-about-title]', 'Sobre ' + name);
    setText('[data-public-professional-bio]', fields.shortBio || profile.bio, 'Apresentação ainda não informada.');
    renderFacts(fields);
    renderStats(professionalProfile.stats);
    var avatarShell = document.querySelector('[data-public-professional-avatar-shell]');
    if (avatarShell) avatarShell.setAttribute('aria-label', 'Avatar de ' + name);
    var quoteLink = document.querySelector('[data-profile-primary-action]');
    var ownerId = clean(profile.id || professionalProfile.userId);
    window.DokeFollowButton?.show(ownerId);
    window.DokeProfessionalPortfolio?.setProfile(ownerId, { author: username ? '@' + username : name });
    window.KontratProfileQuestions?.mount(ownerId);
    window.KontratProfileCertificates?.mount(ownerId);
    window.KontratProfileProducts?.mount(ownerId);
    var reviewsSection = document.getElementById('profile-reviews');
    if (reviewsSection) {
      reviewsSection.dataset.professionalId = ownerId;
      window.DokeProfileReviews?.show();
    }
    var quoteServices = Array.isArray(payload.services) ? payload.services : [];
    if (quoteLink) {
      // O pedido de orçamento abre o mesmo modal do detalhe do anúncio; não existe mais uma página própria.
      quoteLink.setAttribute('href', '#profile-ads');
      quoteLink.setAttribute('aria-haspopup', 'dialog');
      quoteLink.onclick = function (event) {
        event.preventDefault();
        openQuoteModal(quoteLink, quoteServices);
      };
    }
    var mediaReady = renderMedia(profile, name, prepared);

    var verified = document.querySelector('[data-public-professional-verified-badge]');
    if (verified) verified.hidden = professionalProfile.verificationStatus !== 'verified';
    // Selo e trabalhos já estão na tela; faltam a nota e desde quando.
    // A tela só aparece com ela, para o anel da foto não surgir depois.
    var trustReady = Promise.all(Array.from(document.querySelectorAll('[data-trust-line]'), function (node) {
      return window.KontratTrustLine?.show(node, ownerId, ['rating', 'since']);
    }));

    if (Doke.professionalServicesSection && typeof Doke.professionalServicesSection.render === 'function') {
      Doke.professionalServicesSection.render({
        services: Array.isArray(payload.services) ? payload.services : [],
        owner: false,
        countSelector: '[data-public-professional-services-count]'
      });
    }
    return Promise.all([mediaReady, trustReady]);
  }

  function load(profileId) {
    // A leitura da reputação sai junto com as outras; o desenho reaproveita a resposta.
    window.KontratTrustLine?.load(profileId);
    var profileApi = Doke.services && Doke.services.profile;
    var profileRepo = Doke.repositories && Doke.repositories.professionalProfiles;
    var servicesApi = Doke.services && Doke.services.services;
    var prepared = null;
    var profilePromise = Promise.resolve(profileApi && typeof profileApi.getById === 'function' ? profileApi.getById(profileId) : null).then(function (profile) {
      var media = Doke.profileMediaReadiness;
      if (profile && media && typeof media.prepare === 'function') prepared = media.prepare(profile);
      return profile;
    });
    return Promise.all([
      profilePromise,
      profileRepo && typeof profileRepo.getByUserId === 'function' ? profileRepo.getByUserId(profileId) : Promise.resolve(null),
      servicesApi && typeof servicesApi.listByProfessional === 'function'
        ? servicesApi.listByProfessional(profileId, { status: 'active' })
        : Promise.resolve([])
    ]).then(function (results) {
      var payload = { profile: results[0] || null, professionalProfile: results[1] || null, services: results[2] || [] };
      // Link com o id de um cliente: o perfil dele é outra página.
      if (payload.profile && !payload.professionalProfile && String(payload.profile.role || '').toLowerCase() === 'client') {
        window.location.replace('perfil-cliente.html?id=' + encodeURIComponent(profileId));
      }
      return Promise.resolve(render(payload, prepared)).then(function () { return payload; });
    });
  }

  Doke.profileExperience = Doke.profileExperienceCore.createSurface({
    name: 'perfil',
    boundary: 'perfil',
    cachePrefix: 'profile:',
    role: 'public',
    surface: 'public-profile',
    stateDataset: 'profileExperienceState',
    events: ['doke:profile-updated', 'doke:professional-profile-updated', 'doke:service-created', 'doke:service-updated', 'doke:service-deleted'],
    isCurrent: function () {
      return Boolean(document.querySelector('[data-state-boundary="perfil"]'));
    },
    load: load,
    validate: function (context) {
      var professionalProfile = context.payload && context.payload.professionalProfile;
      var valid = Boolean(context.profile && professionalProfile && professionalProfile.status === 'active');
      return {
        valid: valid,
        state: valid ? 'ready' : 'empty',
        reason: valid ? undefined : 'professional-profile-unavailable',
        profile: context.profile,
        payload: context.payload
      };
    }
  });

  function ensurePublicProfileHydration() {
    var boundary = document.querySelector('[data-state-boundary="perfil"]');
    if (!boundary || !window.DokePageHydration || typeof window.DokePageHydration.create !== 'function') return null;
    if (publicProfileHydrationBoundary === boundary && publicProfileHydration && publicProfileHydration.getState() !== 'error') return publicProfileHydration;

    publicProfileHydrationBoundary = boundary;
    publicProfileHydration = window.DokePageHydration.create({
      page: 'perfil',
      root: boundary,
      skeletonSelectors: '[data-profile-hydration-skeleton]',
      readySelectors: '[data-profile-hydration-ready]',
      emptySelectors: '[data-state-empty]',
      errorSelectors: '[data-state-error]',
      skeletonMode: 'route-and-document',
      readyPolicy: 'after-skeleton',
      preserveReadyDuringHydration: false,
      maxDuration: 8000,
      revealReadyOnEmpty: false,
      hasItems: function () { return boundary.dataset.viewState === 'ready'; },
      onRetry: function () { window.DokeInitProfile(); }
    });
    return publicProfileHydration;
  }

  // O carregamento do script e o roteador chamam esta função quase juntos; a segunda chamada reusa a primeira.
  var publicProfileInitInFlight = null;

  // Esta página é o perfil visto por outra pessoa. O dono vai para a página dele, venha de onde vier.
  function ownerPage() {
    var user = Doke.session && Doke.session.getCurrentUser && Doke.session.getCurrentUser();
    if (!user || !user.id) return '';
    var params = new URLSearchParams(window.location.search);
    var asked = params.get('id') || params.get('userId') || params.get('profile');
    if (asked && asked !== String(user.id)) return '';
    var role = String(user.role || user.type || '').trim().toLowerCase();
    return role === 'professional' ? 'perfil-profissional.html' : 'meu-perfil.html';
  }

  window.DokeInitProfile = function DokeInitProfile() {
    var boundary = document.querySelector('[data-state-boundary="perfil"]');
    if (!boundary) return Promise.resolve(null);
    var own = ownerPage();
    if (own) {
      window.location.replace(own + window.location.hash);
      return Promise.resolve(null);
    }
    if (publicProfileInitInFlight) return publicProfileInitInFlight;

    var hydration = ensurePublicProfileHydration();
    if (hydration && typeof hydration.start === 'function') hydration.start();
    var operation = publicProfileInitialized
      ? Doke.profileExperience.query({ force: true })
      : Doke.profileExperience.init();
    publicProfileInitialized = true;

    publicProfileInitInFlight = Promise.resolve(operation).then(function (result) {
      if (hydration && typeof hydration.ready === 'function') hydration.ready({ hasItems: true });
      return result;
    }).catch(function (error) {
      if (hydration && typeof hydration.error === 'function') hydration.error(error);
      throw error;
    });
    var releasePublicProfileInit = function () { publicProfileInitInFlight = null; };
    publicProfileInitInFlight.then(releasePublicProfileInit, releasePublicProfileInit);
    return publicProfileInitInFlight;
  };

  Promise.resolve(window.DokeInitProfile()).catch(function () {});
})();
