/*
 * Doke Ad Card Interactions
 * Owner: components/ad-card-interactions.js
 * Contract:
 * - Provider name/avatar -> advertiser profile.
 * - Reviews/rating -> detail page reviews section.
 * - Location -> search results filtered by location.
 * - Hashtag -> search results filtered by tag/query.
 * - Favorite -> Canonical favorite controller backed by the favorites service.
 * - Remaining card area -> service detail page.
 */
(function () {
  const DETAIL_PAGE = 'detalhe-anuncio.html';
  const PROFILE_PAGE = 'perfil.html';
  const RESULTS_PAGE = 'resultados.html';
  const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const canonicalFavoriteIds = new Map();

  const isUuid = (value) => UUID_PATTERN.test(String(value || '').trim());

  const slugify = (value) => String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

  const textOf = (root, selector) => {
    const node = root?.querySelector(selector);
    return String(node?.textContent || '').replace(/\s+/g, ' ').trim();
  };

  const serviceIdFromHref = (href) => {
    if (!href) return '';
    try {
      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname.split('/').pop() !== DETAIL_PAGE) return '';
      return String(url.searchParams.get('id') || url.searchParams.get('serviceId') || url.searchParams.get('servico') || '').trim();
    } catch (error) {
      return '';
    }
  };

  const getCardServiceId = (card) => {
    const direct = String(card?.dataset?.serviceId || '').trim();
    if (direct) return direct;
    return serviceIdFromHref(card?.querySelector?.('.doke-ad-card__cta[href]')?.getAttribute('href') || '');
  };

  const canonicalIdFromService = (service) => [
    service?.serviceId,
    service?.remoteId,
    service?.remote_id,
    service?.id
  ].map((value) => String(value || '').trim()).find(isUuid) || '';

  const buildCardContext = (card) => {
    const provider = card.dataset.adProvider || textOf(card, '.doke-ad-card__seller-name') || textOf(card, '.doke-ad-card__seller .doke-ad-card__title') || textOf(card, '.doke-ad-card__title');
    const category = card.dataset.adCategory || textOf(card, '.doke-ad-card__category');
    const locationText = card.dataset.adLocation || textOf(card, '.doke-ad-card__location-text span') || textOf(card, '.doke-ad-card__location');
    const firstTag = textOf(card, '.doke-ad-card__tags span');
    const slugBase = [provider, category].filter(Boolean).join(' ');
    const ad = card.dataset.adSlug || slugify(slugBase || 'anuncio');

    return {
      provider,
      category,
      locationText,
      firstTag,
      ad,
      serviceId: getCardServiceId(card),
      providerUserId: isUuid(card.dataset.providerUserId) ? card.dataset.providerUserId.trim() : ''
    };
  };

  const withParams = (base, params, hash) => {
    const url = new URL(base, window.location.href);
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null && String(value).trim() !== '') {
        url.searchParams.set(key, value);
      }
    });
    if (hash) url.hash = hash.replace(/^#/, '');
    return `${url.pathname.split('/').pop()}${url.search}${url.hash}`;
  };

  const withHash = (href, hash) => {
    const url = new URL(href, window.location.href);
    url.hash = hash ? String(hash).replace(/^#/, '') : '';
    return `${url.pathname.split('/').pop()}${url.search}${url.hash}`;
  };

  const resolveDetailHref = (card, context, hash) => {
    const serviceId = String(context?.serviceId || getCardServiceId(card) || '').trim();
    if (!serviceId) return '';
    const serviceApi = window.Doke?.services?.services;
    const href = typeof serviceApi?.getDetailUrl === 'function'
      ? serviceApi.getDetailUrl(serviceId)
      : withParams(DETAIL_PAGE, { id: serviceId });
    return href && hash ? withHash(href, hash) : href;
  };

  const go = (href) => {
    if (href) window.location.assign(href);
  };

  const dispatchFavoriteResolutionError = (button, error) => {
    const normalized = error instanceof Error ? error : new Error('Não foi possível identificar este anúncio.');
    if (!normalized.code) normalized.code = 'DOKE_FAVORITES_SERVICE_ID_UNAVAILABLE';
    button.dataset.favoriteState = 'error';
    button.title = normalized.message;
    document.dispatchEvent(new CustomEvent('doke:service-favorite-error', {
      detail: {
        serviceId: String(button.dataset.favoriteServiceId || ''),
        code: normalized.code,
        error: normalized.message,
        operation: 'resolve-service-id'
      }
    }));
    return normalized;
  };

  const resolveCanonicalFavoriteId = async (button) => {
    const card = button?.closest?.('.doke-ad-card');
    const current = String(button?.dataset?.favoriteServiceId || getCardServiceId(card) || '').trim();
    if (isUuid(current)) return current;
    if (!current) throw dispatchFavoriteResolutionError(button, new Error('Anúncio sem identificador válido.'));

    if (!canonicalFavoriteIds.has(current)) {
      const serviceApi = window.Doke?.services?.services;
      if (!serviceApi?.getById) {
        const unavailable = new Error('Catálogo canônico indisponível para resolver o anúncio.');
        unavailable.code = 'DOKE_FAVORITES_SERVICE_RESOLVER_UNAVAILABLE';
        throw dispatchFavoriteResolutionError(button, unavailable);
      }
      canonicalFavoriteIds.set(current, Promise.resolve(serviceApi.getById(current)).then((service) => {
        const canonicalId = canonicalIdFromService(service);
        if (!canonicalId) {
          const missing = new Error('O anúncio não possui identificador canônico para favoritos.');
          missing.code = 'DOKE_FAVORITES_SERVICE_ID_UNAVAILABLE';
          throw missing;
        }
        return canonicalId;
      }).catch((error) => {
        canonicalFavoriteIds.delete(current);
        throw error;
      }));
    }

    try {
      const canonicalId = await canonicalFavoriteIds.get(current);
      if (card) {
        if (!card.dataset.publicServiceId && current !== canonicalId) card.dataset.publicServiceId = current;
        card.dataset.serviceId = canonicalId;
        const cta = card.querySelector('.doke-ad-card__cta[href]');
        if (cta) cta.href = withParams(DETAIL_PAGE, { id: canonicalId });
      }
      button.dataset.favoriteServiceId = canonicalId;
      return canonicalId;
    } catch (error) {
      throw dispatchFavoriteResolutionError(button, error);
    }
  };

  const toggleFavorite = async (button) => {
    const controller = window.Doke?.serviceFavoritesController;
    if (!controller?.toggleButton) {
      const error = new Error('Favoritos indisponíveis no momento.');
      error.code = 'DOKE_FAVORITES_CONTROLLER_UNAVAILABLE';
      throw dispatchFavoriteResolutionError(button, error);
    }
    await resolveCanonicalFavoriteId(button);
    return controller.toggleButton(button, { source: 'ad-card' });
  };

  const hydrateAdCardMedia = (card) => {
    if (!card || card.dataset.adMediaHydrated === '1') return;

    /* CSS-background cards already reserve their final media geometry in the
       component stylesheet. Do not add a loading overlay after first paint; it
       makes tablet cards look different while images are already being fetched
       by CSS. Explicit data-rendered skeletons can use is-media-skeleton from
       the renderer without changing the card shell. */
    card.dataset.adMediaHydrated = '1';
    card.dataset.mediaState = 'static-background';
    card.classList.remove('is-media-loading', 'is-media-ready');
  };

  const ensureSellerIdentity = (card) => {
    if (!card || card.querySelector('.doke-ad-card__seller')) return;
    const body = card.querySelector('.doke-ad-card__body');
    const title = body?.querySelector(':scope > .doke-ad-card__title');
    const avatar = body?.querySelector('.doke-ad-card__location .doke-ad-card__avatar');
    const provider = String(card.dataset.adProvider || '').trim();
    if (!body || !title || !avatar) return;

    const titleText = String(title.textContent || '').replace(/\s+/g, ' ').trim();
    const titleRole = card.dataset.adTitleRole || (provider && provider !== titleText ? 'service' : 'provider');
    const rating = body.querySelector(':scope > .doke-ad-card__rating');
    const category = body.querySelector(':scope > .doke-ad-card__category');
    const seller = document.createElement('div');
    seller.className = 'doke-ad-card__seller' + (titleRole === 'provider' ? ' doke-ad-card__seller--primary' : '');
    const copy = document.createElement('span');
    copy.className = 'doke-ad-card__seller-copy';

    const avatarUrl = String(card.dataset.adAvatar || '').trim();
    if (avatarUrl && !avatar.querySelector('img')) {
      avatar.classList.add('has-image');
      avatar.replaceChildren();
      const image = document.createElement('img');
      image.className = 'doke-ad-card__avatar-image';
      image.src = avatarUrl;
      image.alt = '';
      image.loading = 'lazy';
      avatar.appendChild(image);
    }

    seller.appendChild(avatar);
    if (titleRole === 'provider') {
      title.classList.add('doke-ad-card__seller-name');
      copy.appendChild(title);
    } else {
      const name = document.createElement('strong');
      name.className = 'doke-ad-card__seller-name';
      name.textContent = provider || 'Profissional Kontrat';
      copy.appendChild(name);
    }

    if (rating) {
      const meta = document.createElement('span');
      meta.className = 'doke-ad-card__seller-meta';
      meta.appendChild(rating);
      copy.appendChild(meta);
    }
    seller.appendChild(copy);

    const insertionPoint = titleRole === 'provider' ? category : title;
    if (insertionPoint?.nextSibling) {
      body.insertBefore(seller, insertionPoint.nextSibling);
    } else {
      body.appendChild(seller);
    }
  };

  const handleAdCardClick = (event) => {
    const card = event.target.closest('.doke-ad-card');
    if (!card) return;

    const favorite = event.target.closest('.doke-ad-card__favorite');
    if (favorite) {
      event.preventDefault();
      event.stopPropagation();
      toggleFavorite(favorite).catch(() => false);
      return;
    }

    const currentInteractive = event.target.closest('a, button, input, select, textarea, [role="button"]');
    const clickedCta = event.target.closest('.doke-ad-card__cta');
    const semanticCardControl = event.target.closest('.doke-ad-card__seller, .doke-ad-card__seller-name, .doke-ad-card__avatar, .doke-ad-card__rating, .doke-ad-card__location, .doke-ad-card__tags span');
    if (currentInteractive && !clickedCta && !semanticCardControl) return;

    const context = buildCardContext(card);

    if (event.target.closest('.doke-ad-card__seller, .doke-ad-card__seller-name, .doke-ad-card__avatar')) {
      event.preventDefault();
      if (context.providerUserId) go(withParams(PROFILE_PAGE, {
        id: context.providerUserId,
        from: 'ad-card'
      }));
      return;
    }

    if (event.target.closest('.doke-ad-card__rating')) {
      event.preventDefault();
      go(resolveDetailHref(card, context, 'avaliacoes'));
      return;
    }

    if (event.target.closest('.doke-ad-card__location, .doke-ad-card__location-text')) {
      event.preventDefault();
      go(withParams(RESULTS_PAGE, {
        location: context.locationText,
        tipo: 'anuncios'
      }));
      return;
    }

    const tag = event.target.closest('.doke-ad-card__tags span, .doke-ad-card__tags a, .doke-ad-card__tag');
    if (tag) {
      event.preventDefault();
      const cleanTag = String(tag.textContent || '').replace('#', '').trim();
      go(withParams(RESULTS_PAGE, {
        q: cleanTag ? `#${cleanTag}` : context.firstTag,
        tag: cleanTag,
        tipo: 'anuncios'
      }));
      return;
    }

    if (clickedCta) return;

    event.preventDefault();
    go(resolveDetailHref(card, context));
  };

  const handleAdCardKeydown = (event) => {
    if (event.defaultPrevented || (event.key !== 'Enter' && event.key !== ' ')) return;
    const target = event.target.closest('.doke-ad-card__seller, .doke-ad-card__seller-name, .doke-ad-card__avatar, .doke-ad-card__rating, .doke-ad-card__location, .doke-ad-card__tags span');
    if (!target) return;
    event.preventDefault();
    target.click?.();
  };

  const hydrateAdCards = () => {
    document.querySelectorAll('.doke-ad-card').forEach((card) => {
      if (card.dataset.adInteractionsHydrated === '1') return;
      card.dataset.adInteractionsHydrated = '1';

      ensureSellerIdentity(card);
      const context = buildCardContext(card);
      card.dataset.adSlug = context.ad;
      if (context.provider) card.dataset.adProvider = context.provider;
      if (context.category) card.dataset.adCategory = context.category;
      if (context.locationText) card.dataset.adLocation = context.locationText;

      const seller = card.querySelector('.doke-ad-card__seller');
      const avatar = card.querySelector('.doke-ad-card__avatar');
      const rating = card.querySelector('.doke-ad-card__rating');
      const location = card.querySelector('.doke-ad-card__location');
      const favorite = card.querySelector('.doke-ad-card__favorite');

      [
        [seller, context.providerUserId ? `Abrir perfil de ${context.provider || 'anunciante'}` : ''],
        [avatar, context.providerUserId ? `Abrir perfil de ${context.provider || 'anunciante'}` : ''],
        [rating, context.serviceId ? 'Ver avaliações do anúncio' : ''],
        [location, 'Buscar anúncios nesta localização']
      ].forEach(([node, label]) => {
        if (!node) return;
        if (!label) {
          node.removeAttribute('role');
          node.removeAttribute('tabindex');
          node.removeAttribute('aria-label');
          return;
        }
        node.setAttribute('role', 'button');
        node.setAttribute('tabindex', '0');
        node.setAttribute('aria-label', label);
      });

      card.querySelectorAll('.doke-ad-card__tags span').forEach((tag) => {
        const cleanTag = String(tag.textContent || '').trim();
        tag.setAttribute('role', 'button');
        tag.setAttribute('tabindex', '0');
        tag.setAttribute('aria-label', `Buscar por ${cleanTag}`);
      });

      if (favorite) {
        favorite.dataset.serviceFavorite = '';
        if (context.serviceId) favorite.dataset.favoriteServiceId = context.serviceId;
        favorite.setAttribute('aria-pressed', favorite.classList.contains('is-active') ? 'true' : 'false');
        window.Doke?.serviceFavoritesController?.hydrate?.(card);
      }

      hydrateAdCardMedia(card);

      const cta = card.querySelector('.doke-ad-card__cta');
      if (cta && cta.tagName === 'A') {
        const href = resolveDetailHref(card, context);
        if (href) {
          cta.href = href;
          cta.removeAttribute('aria-disabled');
          cta.removeAttribute('tabindex');
        } else {
          cta.removeAttribute('href');
          cta.setAttribute('aria-disabled', 'true');
          cta.setAttribute('tabindex', '-1');
          cta.textContent = 'Serviço indisponível';
          cta.setAttribute('aria-label', 'Serviço indisponível');
        }
      }
    });
  };

  document.addEventListener('click', handleAdCardClick, true);
  document.addEventListener('keydown', handleAdCardKeydown);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', hydrateAdCards, { once: true });
  } else {
    hydrateAdCards();
  }

  const observer = new MutationObserver((mutations) => {
    if (mutations.some((mutation) => Array.from(mutation.addedNodes || []).some((node) => node.nodeType === 1 && (node.matches?.('.doke-ad-card') || node.querySelector?.('.doke-ad-card'))))) {
      hydrateAdCards();
    }
  });

  observer.observe(document.documentElement, { childList: true, subtree: true });

  window.Doke = window.Doke || {};
  window.Doke.adCardInteractions = Object.freeze({
    hydrate: hydrateAdCards,
    getCardServiceId,
    resolveDetailHref,
    resolveCanonicalFavoriteId
  });
})();
