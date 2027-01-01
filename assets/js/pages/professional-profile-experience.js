(function () {
  'use strict';

  var Doke = window.Doke || (window.Doke = {});
  var professionalSurface = null;
  var professionalHydration = null;
  var professionalHydrationBoundary = null;
  var professionalInitialization = null;
  var professionalInitializationBoundary = null;
  var professionalReadyBoundary = null;
  var professionalLastPayload = null;
  var preparedProfessionalMedia = new WeakMap();
  var professionalEditorState = { avatarUrl: "", coverUrl: "" };


  function clean(value) {
    return String(value == null ? '' : value).trim();
  }

  function initialsFromName(value) {
    var parts = clean(value).split(/\s+/).filter(Boolean).slice(0, 2);
    return parts.map(function (part) { return part.charAt(0).toUpperCase(); }).join('') || '—';
  }

  function setText(selector, value) {
    var node = document.querySelector(selector);
    if (node) node.textContent = value;
  }

  function renderProfessionalProfile(payload) {
    payload = payload || {};
    var prepared = preparedProfessionalMedia.get(payload);
    preparedProfessionalMedia.delete(payload);
    var userProfile = payload.profile || {};
    var professionalProfile = payload.professionalProfile || {};
    var fields = professionalProfile.payload || {};
    var sessionUser = payload.user || {};
    var reviewsSection = document.getElementById('profile-reviews');
    if (reviewsSection) {
      reviewsSection.dataset.professionalId = userProfile.id || professionalProfile.userId || sessionUser.id || '';
      window.DokeProfileReviews?.show();
    }
    var name = clean(userProfile.name || sessionUser.name || sessionUser.displayName) || 'Perfil profissional';
    var handle = clean(userProfile.handle || sessionUser.handle || sessionUser.username);
    var city = clean(userProfile.city || sessionUser.city);
    var state = clean(userProfile.state || sessionUser.state);
    var location = [city, state].filter(Boolean).join(', ');
    Doke.setHeaderProfileLocation?.(sessionUser.id, { city: city, state: state });

    var username = handle.replace(/^@+/, '');
    window.DokeFollowList?.bind(sessionUser.id);
    window.KontratProfileQuestions?.mount(sessionUser.id);
    window.KontratProfileCertificates?.mount(sessionUser.id);
    window.KontratProfileProducts?.mount(sessionUser.id);
    window.DokeProfessionalPortfolio?.setProfile(sessionUser.id, {
      canPublish: professionalProfile.status === 'active' && professionalProfile.verificationStatus === 'verified',
      author: username ? '@' + username : name
    });
    if (username) setText('[data-professional-name]', '@' + username);
    else if (Doke.profilePresentation && typeof Doke.profilePresentation.setDisplayName === 'function') {
      Doke.profilePresentation.setDisplayName('[data-professional-name]', name, 'Perfil profissional');
    } else {
      setText('[data-professional-name]', name);
    }
    var meta = [username ? Doke.profilePresentation.shortName(name) : '', location].filter(Boolean).join(' · ');
    setText('[data-professional-meta]', meta || 'Perfil profissional ativo');
    setText('[data-professional-avatar]', clean(userProfile.initials || sessionUser.initials) || initialsFromName(name));
    setText('[data-professional-bio]', clean(fields.shortBio || userProfile.bio) || 'Complete sua apresentação profissional para contar aos clientes o que você faz.');
    setText('[data-professional-about-title]', 'Sobre ' + name);
    setText('[data-professional-followers]', payload.followCounts?.followers ?? '—');
    setText('[data-professional-following]', payload.followCounts?.following ?? '—');
    setText('[data-professional-jobs]', professionalProfile.stats?.completedOrders ?? '—');
    setText('[data-professional-category]', clean(fields.mainCategory || fields.otherCategory) || 'Não informada');
    setText('[data-professional-specialties]', clean(fields.specialties) || 'Não informadas');
    setText('[data-professional-experience]', clean(fields.experienceYears) || 'Não informada');
    setText('[data-professional-region]', clean(fields.serviceRegion || location) || 'Não informado');

    var avatar = document.querySelector('.profile-avatar');
    if (avatar) avatar.setAttribute('aria-label', 'Avatar de ' + name);
    var avatarImage = document.querySelector('[data-professional-avatar-image]');
    var avatarInitials = document.querySelector('[data-professional-avatar]');
    var coverImage = document.querySelector('[data-professional-cover-image]');
    var coverMark = document.querySelector('.profile-hero__cover-mark');
    var mediaReady = Doke.profileMediaReadiness && typeof Doke.profileMediaReadiness.commit === 'function'
      ? Doke.profileMediaReadiness.commit({
          prepared: prepared,
          avatarUrl: userProfile.avatarUrl,
          coverUrl: userProfile.coverUrl,
          avatarImage: avatarImage,
          avatarFallback: avatarInitials,
          coverImage: coverImage,
          coverFallback: coverMark,
          avatarAlt: 'Foto de ' + name,
          coverAlt: 'Capa do perfil de ' + name
        })
      : Promise.resolve();
    professionalEditorState.avatarUrl = clean(userProfile.avatarUrl);
    professionalEditorState.coverUrl = clean(userProfile.coverUrl);
    window.Doke.profilePresentation?.showCategory?.(fields, payload.services);
    window.KontratProfileCompletion?.render(document.querySelector('[data-profile-completion]'), {
      photo: userProfile.avatarUrl,
      cover: userProfile.coverUrl,
      about: clean(fields.shortBio || userProfile.bio),
      category: clean(fields.mainCategory || fields.otherCategory),
      city: city,
      ads: (payload.services || []).some(function (service) { return service.status === 'active'; })
    });
    // Mesma linha e mesma cor de borda que os visitantes veem.
    // A tela só aparece com ela, para o anel da foto não surgir depois.
    var trustReady = window.KontratTrustLine?.show(document.querySelector('[data-trust-line]'), userProfile.id || professionalProfile.userId || sessionUser.id, ['rating', 'since']);

    if (Doke.professionalServicesSection && typeof Doke.professionalServicesSection.render === 'function') {
      Doke.professionalServicesSection.render({
        services: Array.isArray(payload.services) ? payload.services : [],
        owner: true,
        countSelector: '[data-professional-services-count]'
      });
    }
    window.DokeInitProfileQuoteTemplateMetrics?.((payload.services || []).filter(function (service) {
      return service.status !== 'draft';
    }));
    return Promise.all([mediaReady, trustReady]);
  }

  function loadProfessionalContext(profileId) {
    // A leitura da reputação sai junto com as outras; o desenho reaproveita a resposta.
    window.KontratTrustLine?.load(profileId);
    var profilePromise = Doke.services && Doke.services.profile && typeof Doke.services.profile.getById === 'function'
      ? Promise.resolve(Doke.services.profile.getById(profileId))
      : Promise.resolve((Doke.session && Doke.session.getCurrentUser && Doke.session.getCurrentUser()) || null).then(function (user) {
          return user ? (user.profile || user) : null;
        });
    var prepared = null;
    profilePromise = profilePromise.then(function (profile) {
      var media = Doke.profileMediaReadiness;
      if (profile && media && typeof media.prepare === 'function') prepared = media.prepare(profile);
      return profile;
    });
    var repository = Doke.repositories && Doke.repositories.professionalProfiles;
    var professionalPromise = repository && typeof repository.getByUserId === 'function'
      ? Promise.resolve(repository.getByUserId(profileId))
      : Promise.resolve(null);
    var user = Doke.session && typeof Doke.session.getCurrentUser === 'function' ? Doke.session.getCurrentUser() : null;
    var servicesApi = Doke.services && Doke.services.services;
    var servicesPromise = servicesApi && typeof servicesApi.listByProfessional === 'function'
      ? Promise.resolve(servicesApi.listByProfessional(profileId, { status: ['active', 'inactive', 'draft', 'archived'], sort: 'updated_desc' }))
      : Promise.resolve([]);

    var follows = window.DokeFollowsRepository;
    var followCountsPromise = follows && user && String(user.id) === String(profileId)
      ? follows.counts(profileId).catch(function (error) {
          console.warn('[Doke][perfil-profissional] Contadores sociais indisponíveis', error);
          return null;
        })
      : Promise.resolve(null);
    return Promise.all([profilePromise, professionalPromise, servicesPromise, followCountsPromise]).then(function (results) {
      var payload = { profile: results[0] || null, professionalProfile: results[1] || null, services: results[2] || [], user: user || null, followCounts: results[3] };
      if (prepared) preparedProfessionalMedia.set(payload, prepared);
      return payload;
    });
  }

  function ensureHydration() {
    var boundary = document.querySelector('[data-state-boundary="perfil-profissional"]');
    bindProfessionalServicesActions();
    if (!boundary || !window.DokePageHydration || typeof window.DokePageHydration.create !== 'function') return null;
    if (professionalHydrationBoundary === boundary && professionalHydration &&
        professionalHydration.getState() !== 'error') return professionalHydration;

    var retry = professionalHydrationBoundary === boundary && professionalHydration?.getState() === 'error';
    professionalHydrationBoundary = boundary;
    professionalHydration = window.DokePageHydration.create({
      page: 'perfil-profissional',
      root: boundary,
      skeletonSelectors: '[data-professional-profile-hydration-skeleton]',
      readySelectors: '[data-professional-profile-hydration-ready]',
      errorSelectors: '[data-state-error]',
      skeletonMode: retry ? 'always' : 'hard-load',
      readyPolicy: 'after-skeleton',
      preserveReadyDuringHydration: true,
      minDuration: 0,
      maxDuration: 9000,
      hasItems: function () { return true; },
      onRetry: function () { window.DokeInitProfessionalProfile(); }
    });
    return professionalHydration;
  }

  function ensureSurface() {
    if (professionalSurface) return professionalSurface;
    if (!Doke.profileExperienceCore) throw new Error('O core de perfil profissional não está disponível.');

    professionalSurface = Doke.profileExperienceCore.createSurface({
      name: 'perfil-profissional',
      boundary: 'perfil-profissional',
      cachePrefix: 'profile-professional:',
      role: 'professional',
      surface: 'owner-professional',
      stateDataset: 'professionalProfileExperienceState',
      events: [
        'doke:profile-updated', 'doke:service-created', 'doke:service-updated', 'doke:service-deleted',
        'doke:portfolio-updated', 'doke:review-created', 'doke:review-updated', 'doke:auth-session-change'
      ],
      load: function (profileId) {
        return loadProfessionalContext(profileId);
      },
      validate: function (context) {
        var role = context.role;
        var valid = !role || role === 'professional' || role === 'profissional' || role === 'provider';
        return {
          valid: valid,
          state: valid ? 'ready' : 'error',
          reason: valid ? undefined : 'profile-role-mismatch',
          profile: context.profile,
          payload: context.payload
        };
      }
    });

    Doke.professionalProfileExperience = professionalSurface;
    return professionalSurface;
  }

  function editorDialog() {
    return document.querySelector('[data-professional-profile-editor]');
  }

  function editorField(name) {
    return document.querySelector('[data-professional-editor-field="' + name + '"]');
  }

  function setEditorStatus(message, state) {
    var node = document.querySelector('[data-professional-profile-editor-status]');
    if (!node) return;
    node.textContent = message || '';
    node.dataset.state = state || '';
  }

  function populateEditor(payload) {
    payload = payload || professionalLastPayload || {};
    var profile = payload.profile || {};
    var professionalProfile = payload.professionalProfile || {};
    var fields = professionalProfile.payload || {};
    var user = payload.user || {};
    var values = {
      name: profile.name || user.name || user.displayName || '',
      city: profile.city || user.city || '',
      state: profile.state || user.state || '',
      mainCategory: fields.mainCategory || fields.otherCategory || '',
      specialties: fields.specialties || '',
      shortBio: fields.shortBio || profile.bio || '',
      serviceRegion: fields.serviceRegion || '',
      experienceYears: fields.experienceYears || ''
    };
    professionalEditorState.handle = profile.handle || user.handle || user.username || '';
    Object.keys(values).forEach(function (name) {
      var input = editorField(name);
      if (input) input.value = values[name];
    });
    professionalEditorState.avatarUrl = clean(profile.avatarUrl);
    professionalEditorState.coverUrl = clean(profile.coverUrl);
    setEditorStatus('', '');
    professionalEditorState.saved = JSON.stringify(collectEditorPayload());
  }

  function openEditor() {
    var dialog = editorDialog();
    if (!dialog) return;
    populateEditor();
    window.KontratSpecialtySuggestions?.render(dialog.querySelector('[data-specialty-suggestions]'), editorField('specialties'))
      .catch(function (error) { console.warn('[KontratSpecialtySuggestions]', error); });
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    window.setTimeout(function () {
      var target = dialog.querySelector('[data-professional-editor-field="name"]');
      if (target) target.focus();
    }, 0);
  }

  function closeEditor() {
    var dialog = editorDialog();
    if (!dialog) return;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  }

  // Como em Configurações: sair com algo digitado e não salvo pede confirmação.
  function requestCloseEditor() {
    var changed = JSON.stringify(collectEditorPayload()) !== professionalEditorState.saved;
    if (!changed || !window.DokeDialog) return Promise.resolve(closeEditor());
    return Promise.resolve(window.DokeDialog.confirm('As alterações do perfil ainda não foram salvas.', {
      title: 'Sair sem salvar?', confirmText: 'Sair sem salvar', cancelText: 'Voltar'
    })).then(function (leave) {
      if (!leave) return;
      window.DokeFormAutosave?.clear(document.querySelector('[data-professional-profile-editor-form]'));
      closeEditor();
    });
  }

  function collectEditorPayload() {
    function value(name) {
      var input = editorField(name);
      return input ? input.value : '';
    }
    return {
      name: value('name'),
      // O @ só muda em Configurações, onde vale o limite de um mês.
      handle: professionalEditorState.handle,
      city: value('city'),
      state: value('state').trim().toUpperCase(),
      mainCategory: value('mainCategory'),
      specialties: value('specialties'),
      shortBio: value('shortBio'),
      serviceRegion: value('serviceRegion'),
      experienceYears: value('experienceYears'),
      avatarUrl: professionalEditorState.avatarUrl,
      coverUrl: professionalEditorState.coverUrl
    };
  }

  function currentProfessionalPayloadWithMedia(key, url) {
    var payload = professionalLastPayload || {};
    var profile = payload.profile || {};
    var professionalProfile = payload.professionalProfile || {};
    var fields = professionalProfile.payload || {};
    var user = payload.user || {};
    return {
      name: profile.name || user.name || user.displayName || '',
      handle: profile.handle || user.handle || user.username || '',
      city: profile.city || user.city || '',
      state: profile.state || user.state || '',
      mainCategory: fields.mainCategory || fields.otherCategory || '',
      specialties: fields.specialties || '',
      shortBio: fields.shortBio || profile.bio || '',
      serviceRegion: fields.serviceRegion || '',
      experienceYears: fields.experienceYears || '',
      avatarUrl: key === 'avatarUrl' ? url : clean(profile.avatarUrl),
      coverUrl: key === 'coverUrl' ? url : clean(profile.coverUrl)
    };
  }

  function quickFileInput(kind) {
    return document.querySelector('[data-professional-quick-file="' + kind + '"]');
  }

  function saveQuickMedia(kind, file) {
    var profileService = Doke.services && Doke.services.profile;
    var professionalService = Doke.services && Doke.services.professionalProfile;
    var key = kind === 'cover' ? 'coverUrl' : 'avatarUrl';
    var label = kind === 'cover' ? 'capa' : 'foto';
    if (!file || !profileService || typeof profileService.prepareLocalImage !== 'function') return Promise.resolve();
    if (!professionalService || typeof professionalService.update !== 'function') {
      return Promise.reject(new Error('A persistência do perfil profissional está indisponível.'));
    }

    var trigger = document.querySelector('[data-professional-edit-focus="' + kind + '"]');
    if (trigger) {
      trigger.disabled = true;
      trigger.setAttribute('aria-busy', 'true');
    }

    return Promise.resolve(profileService.prepareLocalImage(file)).then(function (url) {
      return professionalService.update(currentProfessionalPayloadWithMedia(key, url));
    }).then(function () {
      var user = Doke.session && Doke.session.getCurrentUser && Doke.session.getCurrentUser();
      return loadProfessionalContext(user && user.id);
    }).then(function (payload) {
      professionalLastPayload = payload;
      renderProfessionalProfile(payload);
      window.dispatchEvent(new CustomEvent('doke:professional-media-updated', {
        detail: { kind: kind, userId: payload && payload.user && payload.user.id }
      }));
    }).catch(function (error) {
      window.DokeDialog.alert(window.KontratErrorText(error, 'Não foi possível atualizar a ' + label + '.'));
      throw error;
    }).finally(function () {
      if (trigger) {
        trigger.disabled = false;
        trigger.removeAttribute('aria-busy');
      }
      var input = quickFileInput(kind);
      if (input) input.value = '';
    });
  }

  function saveEditor(event) {
    event.preventDefault();
    var service = Doke.services && Doke.services.professionalProfile;
    var saveButton = document.querySelector('[data-professional-profile-editor-save]');
    if (!service || typeof service.update !== 'function') {
      setEditorStatus('A edição do perfil profissional está indisponível.', 'error');
      return;
    }
    if (saveButton) {
      saveButton.disabled = true;
      saveButton.textContent = 'Salvando…';
    }
    setEditorStatus('Salvando alterações…', 'loading');
    Promise.resolve(service.update(collectEditorPayload())).then(function () {
      return loadProfessionalContext((Doke.session && Doke.session.getCurrentUser && Doke.session.getCurrentUser() || {}).id);
    }).then(function (payload) {
      professionalLastPayload = payload;
      renderProfessionalProfile(payload);
      window.DokeFormAutosave?.clear(document.querySelector('[data-professional-profile-editor-form]'));
      setEditorStatus('Perfil atualizado com sucesso.', 'success');
      window.setTimeout(closeEditor, 450);
    }).catch(function (error) {
      setEditorStatus(window.KontratErrorText(error, 'Não foi possível salvar o perfil.'), 'error');
    }).finally(function () {
      if (saveButton) {
        saveButton.disabled = false;
        saveButton.textContent = 'Salvar alterações';
      }
    });
  }

  function bindEditor(boundary) {
    if (!boundary || boundary.dataset.professionalEditGuardBound === 'true') return;
    boundary.dataset.professionalEditGuardBound = 'true';
    boundary.addEventListener('click', function (event) {
      var trigger = event.target && event.target.closest('[data-professional-edit-action]');
      if (!trigger) return;
      event.preventDefault();
      var access = Doke.services && Doke.services.professionalAccess;
      var action = access && access.ACTIONS && access.ACTIONS.EDIT_PROFILE || 'edit_professional_profile';
      if (!access || typeof access.can !== 'function') return;
      access.can(action).then(function (result) {
        if (!result || !result.allowed) {
          return access.guardPage(action, {
            guardName: 'professional-profile-edit',
            source: 'perfil-profissional.html#edit',
            hardRedirect: true
          });
        }
        var mediaKind = trigger.getAttribute('data-professional-edit-focus');
        if (mediaKind === 'avatar' || mediaKind === 'cover') {
          var input = quickFileInput(mediaKind);
          if (input) input.click();
          return null;
        }
        openEditor();
        return null;
      }).catch(function (error) {
        console.error('[Doke][perfil-profissional] Falha ao autorizar edição', error);
        setEditorStatus(error && error.message ? error.message : 'Não foi possível validar a edição do perfil.', 'error');
      });
    });

    var dialog = editorDialog();
    if (!dialog || dialog.dataset.bound === 'true') return;
    dialog.dataset.bound = 'true';
    dialog.querySelectorAll('[data-professional-profile-editor-close]').forEach(function (button) {
      button.addEventListener('click', function (event) {
        // O link para Configurações espera a confirmação antes de sair da página.
        var href = button.getAttribute('href');
        if (href) { event.preventDefault(); event.stopPropagation(); }
        requestCloseEditor().then(function () {
          if (!href || dialog.open) return;
          if (window.DokeNavigate) window.DokeNavigate(href);
          else window.location.href = href;
        });
      });
    });
    dialog.addEventListener('cancel', function (event) {
      event.preventDefault();
      requestCloseEditor();
    });
    var form = dialog.querySelector('[data-professional-profile-editor-form]');
    if (form) form.addEventListener('submit', saveEditor);
    var quickAvatarInput = quickFileInput('avatar');
    var quickCoverInput = quickFileInput('cover');
    if (quickAvatarInput) quickAvatarInput.addEventListener('change', function () {
      saveQuickMedia('avatar', quickAvatarInput.files && quickAvatarInput.files[0]).catch(function () {});
    });
    if (quickCoverInput) quickCoverInput.addEventListener('change', function () {
      saveQuickMedia('cover', quickCoverInput.files && quickCoverInput.files[0]).catch(function () {});
    });
  }

  function bindProfessionalServicesActions() {
    if (!Doke.professionalServicesSection || typeof Doke.professionalServicesSection.bindOwnerActions !== 'function') return;
    Doke.professionalServicesSection.bindOwnerActions({
      root: document,
      onChanged: function () {
        if (professionalSurface) professionalSurface.query({ force: true }).catch(function () {});
      }
    });
  }

  window.DokeInitProfessionalProfile = function DokeInitProfessionalProfile() {
    var boundary = document.querySelector('[data-state-boundary="perfil-profissional"]');
    if (!boundary) return Promise.resolve(null);
    if (professionalReadyBoundary === boundary) return Promise.resolve(professionalLastPayload);
    if (professionalInitializationBoundary === boundary && professionalInitialization) return professionalInitialization;

    professionalInitializationBoundary = boundary;
    var hydration = ensureHydration();
    hydration?.start();

    var access = Doke.services && Doke.services.professionalAccess;
    var action = access && access.ACTIONS && access.ACTIONS.ACCESS_PROFILE || 'access_professional_profile';

    professionalInitialization = Promise.resolve().then(function () {
      if (!access || typeof access.guardPage !== 'function') {
        throw new Error('O guard profissional não está disponível.');
      }
      return access.guardPage(action, {
        guardName: 'professional-profile-access',
        source: 'perfil-profissional.html',
        hardRedirect: true
      });
    }).then(function (result) {
      if (!result || !result.allowed) return null;
      bindEditor(boundary);
      return ensureSurface().init();
    }).then(function (payload) {
      if (payload === null) return null;
      return Promise.resolve(renderProfessionalProfile(payload)).then(function () {
        hydration?.ready({ hasItems: true });
      professionalReadyBoundary = boundary;
      professionalLastPayload = payload;
      if (typeof window.DokeInitProfileReviews === 'function') {
        window.DokeInitProfileReviews();
      }
        return professionalLastPayload;
      });
    }).catch(function (error) {
      hydration?.error(error, { source: 'professional-profile-controller' });
      throw error;
    }).finally(function () {
      professionalInitialization = null;
    });

    return professionalInitialization;
  };

  Promise.resolve(window.DokeInitProfessionalProfile()).catch(function (error) {
    console.error('[Doke][perfil-profissional] Falha na inicialização', error);
  });
})();
