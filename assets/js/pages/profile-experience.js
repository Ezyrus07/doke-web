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
    return parts.map(function (part) { return part.charAt(0).toUpperCase(); }).join('') || 'DK';
  }

  function setText(selector, value, fallback) {
    var node = document.querySelector(selector);
    if (node) node.textContent = clean(value) || fallback || '';
  }

  function renderMedia(profile, name, prepared) {
    var media = Doke.profileMediaReadiness;
    var avatarImage = document.querySelector('[data-public-professional-avatar-image]');
    var avatarInitials = document.querySelector('[data-public-professional-avatar-initials]');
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

  function render(payload, prepared) {
    payload = payload || {};
    var profile = payload.profile || {};
    var professionalProfile = payload.professionalProfile || {};
    var fields = professionalProfile.payload || {};
    var name = clean(profile.name) || 'Perfil profissional';
    var handle = clean(profile.handle);
    var place = [clean(profile.city), clean(profile.state)].filter(Boolean).join(', ');

    if (Doke.profilePresentation && typeof Doke.profilePresentation.setDisplayName === 'function') {
      Doke.profilePresentation.setDisplayName('[data-public-professional-name]', name, 'Perfil profissional');
    } else {
      setText('[data-public-professional-name]', name);
    }
    setText('[data-public-professional-meta]', [handle ? '@' + handle.replace(/^@+/, '') : '', place].filter(Boolean).join(' · '), 'Perfil profissional ativo');
    setText('[data-public-professional-about-title]', 'Sobre ' + name);
    setText('[data-public-professional-bio]', fields.shortBio || profile.bio, 'Apresentação ainda não informada.');
    var mediaReady = renderMedia(profile, name, prepared);

    var verified = document.querySelector('[data-public-professional-verified-badge]');
    if (verified) verified.hidden = professionalProfile.verificationStatus !== 'verified';

    if (Doke.professionalServicesSection && typeof Doke.professionalServicesSection.render === 'function') {
      Doke.professionalServicesSection.render({
        services: Array.isArray(payload.services) ? payload.services : [],
        owner: false,
        countSelector: '[data-public-professional-services-count]'
      });
    }
    return mediaReady;
  }

  function load(profileId) {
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

  window.DokeInitProfile = function DokeInitProfile() {
    var boundary = document.querySelector('[data-state-boundary="perfil"]');
    if (!boundary) return Promise.resolve(null);

    var hydration = ensurePublicProfileHydration();
    if (hydration && typeof hydration.start === 'function') hydration.start();
    var operation = publicProfileInitialized
      ? Doke.profileExperience.query({ force: true })
      : Doke.profileExperience.init();
    publicProfileInitialized = true;

    return Promise.resolve(operation).then(function (result) {
      if (hydration && typeof hydration.ready === 'function') hydration.ready({ hasItems: true });
      return result;
    }).catch(function (error) {
      if (hydration && typeof hydration.error === 'function') hydration.error(error);
      throw error;
    });
  };

  Promise.resolve(window.DokeInitProfile()).catch(function () {});
})();
