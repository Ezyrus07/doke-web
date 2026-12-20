(() => {
  const initNotifications = () => {
    const root = document.querySelector('[data-notifications-page]');
    if (!root || root.dataset.ready === 'true') return;
    window.DokeCleanupNotifications?.();
    root.dataset.ready = 'true';

    const drawerController = new AbortController();
    const { signal } = drawerController;
    window.DokeHomeDrawer?.create({ signal: drawerController.signal })?.();

    const buttons = [...root.querySelectorAll('[data-filter]')];
    const timeButtons = [...root.querySelectorAll('[data-time-filter]')];
    const notificationsList = root.querySelector('[data-notifications-hydration-ready]');
    const localCards = [];
    let banCountdownTimer = 0;
    let cards = [];
    const refreshCards = () => {
      cards = [...root.querySelectorAll('.notification-card')];
      return cards;
    };
    const empty = root.querySelector('[data-notifications-empty]');
    let notificationsHydrationLocalReady = false;
    let notificationsAccount = '';
    let notificationsAccountRevision = 0;
    let notificationCenterFence = null;
    let notificationsRequest = 0;
    let notificationsRetryFlight = null;
    let committingNotificationItems = false;
    const hydration = window.DokePageHydration?.create({
      page: 'notificacoes',
      root,
      emptySelectors: ['[data-notifications-empty]'],
      skeletonSelectors: ['[data-notifications-hydration-skeleton]'],
      readySelectors: ['[data-notifications-hydration-ready]'],
      skeletonMode: 'hard-load',
      readyPolicy: 'after-skeleton',
      waitFor: ['dom', 'auth', 'local-notifications'],
      minDuration: 0,
      maxDuration: 8000,
      onRetry: () => {
        if (signal.aborted || notificationsRetryFlight) return;
        notificationsRetryFlight = authorizeNotifications().finally(() => {
          notificationsRetryFlight = null;
        });
      },
      hasItems: () => !notificationsHydrationLocalReady || [...root.querySelectorAll('.notification-card')]
        .some((card) => !card.hidden && card.dataset.dismissed !== 'true')
    }) || null;
    hydration?.start();
    hydration?.mark('dom');
    const countNodes = [...document.querySelectorAll('[data-notifications-hero-count]')];
    const pageTitle = root.querySelector('.notifications-page-header__heading h2');
    // Busca e Preferências ficam no cabeçalho da página, fora da lista.
    const searchInputs = [...document.querySelectorAll('[data-notifications-search]')];
    const searchInput = searchInputs[0] || null;
    const searchForms = [...new Set(searchInputs.map((input) => input.closest('form')).filter(Boolean))];
    const searchCloseButtons = [...root.querySelectorAll('.orders-header-search__close')];
    const mobileSearchToggle = root.querySelector('[data-notifications-mobile-search-toggle]');
    const filtersToggles = [...document.querySelectorAll('[data-notifications-filters-toggle]')];
    const filtersPanel = root.querySelector('[data-notifications-filters-panel]');
    let filtersReturnFocus = null;
    const headerControls = root.querySelector('.notifications-page-header__controls');
    const selectToggles = [...document.querySelectorAll('[data-notifications-select-toggle]')];
    const selectionBar = root.querySelector('[data-notifications-selection-bar]');
    const selectSummary = root.querySelector('[data-notifications-select-summary]');
    const selectAllButton = root.querySelector('[data-notifications-select-all]');
    const openSelectedButton = root.querySelector('[data-notifications-open-selected]');
    const openChatSelectedButton = root.querySelector('[data-notifications-open-chat-selected]');
    const settingsToggle = document.querySelector('[data-notifications-settings-toggle]');
    const settingsPanel = root.querySelector('[data-notifications-settings-panel]');
    const settingsClose = root.querySelector('[data-notifications-settings-close]');
    const settingsSave = root.querySelector('[data-notifications-settings-save]');
    const settingsReset = root.querySelector('[data-notifications-settings-reset]');
    const dndDuration = root.querySelector('[data-notification-dnd-duration]');
    const priorityMin = root.querySelector('[data-notification-priority-min]');
    const mutedScopes = root.querySelector('[data-notification-muted-scopes]');
    const mutedScopesList = root.querySelector('[data-notification-muted-scopes-list]');
    const activeChip = root.querySelector('[data-notifications-active-chip]');
    const filterStatusStack = root.querySelector('.notifications-filter-stack');
    const clearFilterButton = root.querySelector('[data-notifications-clear-filter]');
    const activeTimeChip = root.querySelector('[data-notifications-active-time-chip]');
    const filterCountNodes = {
      all: root.querySelector('[data-notifications-filter-count="all"]'),
      unread: root.querySelector('[data-notifications-filter-count="unread"]'),
      orders: root.querySelector('[data-notifications-filter-count="orders"]'),
      messages: root.querySelector('[data-notifications-filter-count="messages"]'),
      ads: root.querySelector('[data-notifications-filter-count="ads"]'),
      payments: root.querySelector('[data-notifications-filter-count="payments"]'),
      social: root.querySelector('[data-notifications-filter-count="social"]')
    };
    const statNodes = {
      all: root.querySelector('[data-notifications-stat="all"]'),
      unread: root.querySelector('[data-notifications-stat="unread"]'),
      orders: root.querySelector('[data-notifications-stat="orders"]'),
      messages: root.querySelector('[data-notifications-stat="messages"]'),
      ads: root.querySelector('[data-notifications-stat="ads"]'),
      social: root.querySelector('[data-notifications-stat="social"]')
    };

    let currentFilter = 'all';
    let currentTimeFilter = 'all';
    let selectionEnabled = false;
    const mobileSearchQuery = window.matchMedia('(max-width: 640px)');
    let longPressTimer = null;

    const getNotificationsService = () => window.Doke?.services?.notifications || null;
    const getNotificationCenter = () => window.Doke?.notificationCenter || null;
    let notificationsAccessAllowed = false;
    const navigateTo = (href, options = {}) => {
      const rawHref = String(href || '').trim();
      if (!rawHref) return false;

      let targetUrl;
      try {
        targetUrl = new URL(rawHref, window.location.href);
      } catch (_error) {
        return false;
      }

      if (targetUrl.origin !== window.location.origin) return false;

      if (typeof window.DokeNavigate === 'function') {
        try {
          const navigation = window.DokeNavigate(targetUrl.href, Object.assign({ source: 'notifications-page' }, options));
          if (navigation !== false) return true;
        } catch (error) {
          console.warn('[Doke][notificacoes] Falha no stable-shell; usando navegação documental.', error);
        }
      }

      window.location.assign(targetUrl.href);
      return true;
    };

    const escapeHtml = (value) => String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

    const toAgeToken = (value) => {
      const date = value ? new Date(value) : new Date();
      const diff = Math.max(0, Date.now() - (Number.isNaN(date.getTime()) ? Date.now() : date.getTime()));
      const minutes = Math.max(1, Math.round(diff / 60000));
      if (minutes < 60) return `${minutes}m`;
      const hours = Math.round(minutes / 60);
      if (hours < 48) return `${hours}h`;
      return `${Math.round(hours / 24)}d`;
    };

    const toTimeLabel = (value) => {
      const date = value ? new Date(value) : new Date();
      if (Number.isNaN(date.getTime())) return 'agora';
      const diff = Math.max(0, Date.now() - date.getTime());
      const minutes = Math.round(diff / 60000);
      if (minutes < 1) return 'agora';
      if (minutes < 60) return `há ${minutes} min`;
      const hours = Math.round(minutes / 60);
      if (hours < 24) return `há ${hours} h`;
      return `há ${Math.round(hours / 24)} d`;
    };

    const getCategoryClass = (category) => {
      if (category === 'messages') return 'notification-card--message';
      if (category === 'orders') return 'notification-card--order';
      if (category === 'ads') return 'notification-card--ad';
      return 'notification-card--info';
    };

    const getIconSvg = (category) => {
      if (category === 'messages') return '<svg viewBox="0 0 24 24"><path d="M4 6h16v10H8l-4 4V6z"></path><path d="M8 10h8"></path><path d="M8 13h5"></path></svg>';
      if (category === 'orders') return '<svg viewBox="0 0 24 24"><path d="M5 6.5h14"></path><path d="M5 11.5h14"></path><path d="M5 16.5h8"></path><rect x="3.5" y="4" width="17" height="16" rx="2.5"></rect></svg>';
      return '<svg viewBox="0 0 24 24"><path d="M12 5v14"></path><path d="M5 12h14"></path></svg>';
    };

    const getBanNotificationState = (notification) => {
      if (!notification || notification.type !== 'community_member_banned') return null;
      try {
        const url = new URL(notification.targetUrl || '', window.location.href);
        const expiresAt = url.searchParams.get('banExpiresAt') || '';
        const expiresAtMs = expiresAt ? Date.parse(expiresAt) : 0;
        return {
          expiresAt,
          expiresAtMs: Number.isFinite(expiresAtMs) ? expiresAtMs : 0,
          reason: url.searchParams.get('banReason') || '',
          moderator: url.searchParams.get('banModerator') || ''
        };
      } catch (_error) {
        return { expiresAt: '', expiresAtMs: 0, reason: '', moderator: '' };
      }
    };

    const formatBanCountdown = (expiresAtMs) => {
      if (!expiresAtMs) return 'Banimento permanente';
      const remainingSeconds = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
      if (!remainingSeconds) return 'Banimento encerrado';
      const days = Math.floor(remainingSeconds / 86400);
      const hours = Math.floor((remainingSeconds % 86400) / 3600);
      const minutes = Math.floor((remainingSeconds % 3600) / 60);
      const seconds = remainingSeconds % 60;
      if (days) return `Tempo restante: ${days}d ${String(hours).padStart(2, '0')}h`;
      if (hours) return `Tempo restante: ${hours}h ${String(minutes).padStart(2, '0')}m`;
      if (minutes) return `Tempo restante: ${minutes}m ${String(seconds).padStart(2, '0')}s`;
      return `Tempo restante: ${seconds}s`;
    };

    const refreshBanNotificationCountdowns = () => {
      if (signal.aborted) return;
      const nodes = [...root.querySelectorAll('[data-notification-ban-countdown]')];
      if (!nodes.length) {
        if (banCountdownTimer) window.clearInterval(banCountdownTimer);
        banCountdownTimer = 0;
        return;
      }
      nodes.forEach((node) => {
        const expiresAtMs = Number(node.dataset.notificationBanExpiresAt || 0);
        node.textContent = formatBanCountdown(expiresAtMs);
        node.classList.toggle('is-expired', Boolean(expiresAtMs && expiresAtMs <= Date.now()));
      });
    };

    const ensureBanNotificationCountdown = () => {
      refreshBanNotificationCountdowns();
      if (banCountdownTimer || !root.querySelector('[data-notification-ban-countdown]')) return;
      banCountdownTimer = window.setInterval(refreshBanNotificationCountdowns, 1000);
    };

    // Filtros além da categoria gravada: o aviso de anúncio chega como "professional"
    // e o de pagamento pode vir ligado a um pedido, então o cartão soma o filtro certo.
    const extraFilterTokens = (notification) => {
      const type = String(notification.type || '');
      const category = String(notification.category || '');
      if (type.startsWith('service_review_')) return ' ads';
      if (category !== 'payments' && /^(payment|dispute)_/.test(type) || category === 'disputes') return ' payments';
      return '';
    };

    const renderLocalNotificationCard = (notification) => {
      const category = notification.category || 'social';
      const isRead = Boolean(notification.read);
      const unreadClass = isRead ? '' : ' is-unread';
      const unreadToken = isRead ? '' : ' unread';
      const actorName = String(notification.actorName || '').trim();
      const actorId = String(notification.actorId || '').trim();
      const initials = actorId && actorName
        ? actorName.split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join('').toLocaleUpperCase('pt-BR')
        : '';
      const date = new Date(notification.createdAt || Date.now());
      const dateAttributes = Number.isNaN(date.getTime()) ? ''
        : ` datetime="${date.toISOString()}" title="${escapeHtml(date.toLocaleString('pt-BR'))}"`;
      const categoryLabel = extraFilterTokens(notification) === ' ads' ? 'Anúncio'
        : { messages: 'Mensagem', orders: 'Pedido', payments: 'Pagamento' }[category] || 'Kontrat';
      const pageUrl = new URL('notificacoes.html', window.location.href);
      let relatedUrl = null;
      try {
        if (notification.targetUrl) {
          const target = new URL(notification.targetUrl, pageUrl);
          if (target.origin === pageUrl.origin && target.href !== pageUrl.href) relatedUrl = target;
        }
      } catch (_error) {
        // A malformed destination leaves the notification readable.
      }
      const banState = getBanNotificationState(notification);
      const banCountdownMarkup = banState
        ? `<div class="notification-card__ban-status" data-notification-ban-countdown data-notification-ban-expires-at="${escapeHtml(String(banState.expiresAtMs || ''))}">${escapeHtml(formatBanCountdown(banState.expiresAtMs))}</div>`
        : '';
      const card = document.createElement('article');
      card.className = `notification-card${unreadClass} ${getCategoryClass(category)} doke-card doke-notification-card`;
      const filterTokens = `${category}${extraFilterTokens(notification)}${unreadToken}`;
      card.dataset.category = filterTokens;
      card.dataset.catégory = filterTokens;
      card.dataset.age = toAgeToken(notification.createdAt);
      card.dataset.notificationId = notification.id;
      card.dataset.domainCard = 'notification';
      card.dataset.localNotification = 'true';
      card.dataset.read = isRead ? 'true' : 'false';
      card.innerHTML = `
        <div class="notification-card__icon doke-avatar" aria-hidden="true">${initials ? escapeHtml(initials) : getIconSvg(category)}</div>
        <div class="notification-card__body">
          <h3 class="notification-card__title">${escapeHtml(notification.title)}<span class="sr-only" data-notification-read-status></span></h3>
          ${notification.body ? `<p class="notification-card__summary">${escapeHtml(notification.body)}</p>` : ''}
          <div class="notification-card__meta">
            <span>${escapeHtml(actorName || categoryLabel)}</span>
            <time class="notification-card__time"${dateAttributes}>${toTimeLabel(notification.createdAt)}</time>
          </div>
          ${banCountdownMarkup}
          ${notification.actionMessage ? `<p class="notification-card__action-status" data-status="${escapeHtml(notification.actionStatus || 'completed')}">${escapeHtml(notification.actionMessage)}</p>` : ''}
          ${relatedUrl ? `<button class="notification-card__primary doke-btn doke-btn--soft doke-btn--sm" type="button" data-notification-action data-notification-target="${escapeHtml(relatedUrl.href)}">${escapeHtml(notification.actionLabel || 'Abrir')}</button>` : ''}
        </div>
      `;
      if (actorId && notification.actorAvatarUrl) {
        try {
          const avatarUrl = new URL(notification.actorAvatarUrl, pageUrl);
          if (avatarUrl.origin === pageUrl.origin && avatarUrl.origin !== 'null') {
            const image = document.createElement('img');
            image.alt = '';
            image.loading = 'lazy';
            image.decoding = 'async';
            image.referrerPolicy = 'no-referrer';
            image.addEventListener('error', () => image.remove(), { once: true });
            card.querySelector('.notification-card__icon').append(image);
            image.src = avatarUrl.href;
          }
        } catch (_error) {
          // The initials or the event icon remain visible.
        }
      }
      return card;
    };

    const syncReadControls = (card) => {
      if (!card) return;
      const isRead = !card.classList.contains('is-unread');
      card.dataset.read = isRead ? 'true' : 'false';

      const status = card.querySelector('[data-notification-read-status]');
      if (status) status.textContent = isRead ? ' — lida' : ' — não lida';
      const button = card.querySelector('[data-mark-read]');
      if (button) button.hidden = isRead;
    };

    const setNotificationRead = async (card) => {
      if (!card || !card.classList.contains('is-unread')) {
        syncReadControls(card);
        return true;
      }

      const id = card.dataset.notificationId || '';
      const service = getNotificationsService();
      if (!id || !service || typeof service.markAsRead !== 'function') {
        throw new Error('Serviço de notificações indisponível.');
      }

      const result = await service.markAsRead(id);
      if (!result) throw new Error('A notificação não pôde ser marcada como lida.');

      getNotificationCenter()?.markRead?.(id);
      card.classList.remove('is-unread');
      const tokens = (card.dataset.catégory || card.dataset.category || '').split(/\s+/).filter((token) => token !== 'unread');
      card.dataset.catégory = tokens.join(' ');
      card.dataset.category = tokens.join(' ');
      syncReadControls(card);
      updatéUnread();
      updatéStats();
      applyFilter(currentFilter, currentTimeFilter);
      return true;
    };

    const finalizeDismissNotification = (card) => {
      if (!card) return;
      const group = card.closest('.notifications-group');
      const hadFocus = card.contains(document.activeElement);
      const visibleCards = hadFocus ? refreshCards().filter((item) => !item.hidden) : [];
      const position = visibleCards.indexOf(card);
      const nextCard = hadFocus ? visibleCards[position + 1] || visibleCards[position - 1] : null;
      card.dataset.dismissed = 'true';
      card.classList.remove('is-dismissing');
      card.remove();

      if (group && !group.querySelector('.notification-card')) {
        group.remove();
      }

      refreshCards();
      updatéUnread();
      updatéStats();
      applyFilter(currentFilter, currentTimeFilter);
      syncEmptyState();
      syncSelectedActions();
      nextCard?.querySelector('.notification-card__context-toggle')?.focus();
    };

    const restoreDismissedCard = (snapshot) => {
      if (!snapshot?.card || !snapshot.parent) return;
      const { card, parent, nextSibling } = snapshot;
      if (!card.isConnected) parent.insertBefore(card, nextSibling?.isConnected ? nextSibling : null);
      card.dataset.dismissed = 'false';
      card.classList.remove('is-dismissing');
      card.removeAttribute('aria-hidden');
      card.querySelectorAll('a, button, input, select, textarea').forEach((control) => {
        control.removeAttribute('tabindex');
        if (control instanceof HTMLButtonElement) control.disabled = false;
      });
      syncReadControls(card);
      refreshCards().forEach(bindNotificationCard);
      updatéUnread();
      updatéStats();
      applyFilter(currentFilter, currentTimeFilter);
      syncEmptyState();
      syncSelectedActions();
    };

    const dismissNotificationCard = (card) => {
      if (!card || card.dataset.dismissed === 'true' || card.classList.contains('is-dismissing')) return;

      const id = card.dataset.notificationId || '';
      const service = getNotificationsService();
      if (!id || !service || typeof service.dismiss !== 'function') {
        document.dispatchEvent(new CustomEvent('doke:notification-action-error', {
          detail: { action: 'dismiss', id, error: 'Serviço de notificações indisponível.' }
        }));
        return;
      }

      const mutation = window.Doke?.experience?.optimistic;
      if (!mutation?.mutate) {
        Promise.resolve(service.dismiss(id))
          .then((result) => {
            if (!result) throw new Error('A notificação não pôde ser dispensada.');
            getNotificationCenter()?.dismiss?.(id);
            finalizeDismissNotification(card);
          })
          .catch(() => restoreDismissedCard({ card, parent: card.parentElement, nextSibling: card.nextSibling }));
        return;
      }

      mutation.mutate({
        key: `notifications:dismiss:${id}`,
        boundary: root,
        finalState: 'ready',
        apply: () => {
          const snapshot = { card, parent: card.parentElement, nextSibling: card.nextSibling };
          card.classList.add('is-dismissing');
          card.setAttribute('aria-hidden', 'true');
          card.querySelectorAll('a, button, input, select, textarea').forEach((control) => {
            control.tabIndex = -1;
            if (control instanceof HTMLButtonElement) control.disabled = true;
          });
          return snapshot;
        },
        request: () => service.dismiss(id).then((result) => {
          if (!result) throw new Error('A notificação não pôde ser dispensada.');
          return result;
        }),
        commit: () => {
          getNotificationCenter()?.dismiss?.(id);
          finalizeDismissNotification(card);
          window.Doke?.experience?.cache?.invalidatePrefix?.('notifications:');
          window.Doke?.stableShellRouter?.invalidate?.('notificacoes.html');
        },
        rollback: (snapshot, error) => {
          restoreDismissedCard(snapshot);
          document.dispatchEvent(new CustomEvent('doke:notification-action-error', {
            detail: { action: 'dismiss', id, error: error?.message || String(error || '') }
          }));
        }
      }).catch(() => {});
    };

    const getCanonicalTodayGroup = () => {
      if (!notificationsList) return null;

      let group = notificationsList.querySelector('[data-local-notifications-group="true"]');

      if (!group) {
        group = document.createElement('div');
        group.className = 'notifications-group';
        group.dataset.localNotificationsGroup = 'true';
        const emptyState = notificationsList.querySelector('[data-notifications-empty]');
        notificationsList.insertBefore(group, emptyState || notificationsList.firstChild);
      }

      return group;
    };

    const bindNotificationCard = (card) => {
      if (!card || card.dataset.runtimeBound === 'true') return;
      card.dataset.runtimeBound = 'true';
      card.classList.add('doke-selectable-card');
      if (!card.hasAttribute('tabindex')) card.tabIndex = 0;

      bindContextActions(card);
      syncReadControls(card);

      card.addEventListener('keydown', (event) => {
        if (!selectionEnabled || event.target !== card || ![' ', 'Enter'].includes(event.key)) return;
        event.preventDefault();
        toggleCardSelected(card);
        syncSelectedActions();
      });

      card.querySelectorAll('[data-notification-action]').forEach((button) => {
        button.addEventListener('click', async (event) => {
          event.preventDefault();
          event.stopPropagation();
          const href = button.dataset.notificationTarget || 'notificacoes.html';
          try {
            await setNotificationRead(card);
          } catch (error) {
            console.error('[Doke][notificacoes] Falha ao persistir leitura antes da ação.', error);
          } finally {
            navigateTo(href);
          }
        });
      });

      card.addEventListener('click', async (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.closest(selectableCardInteractiveSelector) || target.closest('.doke-menu')) return;
        if (selectionEnabled) {
          if (target.closest(selectableCardInteractiveSelector)) return;
          event.preventDefault();
          toggleCardSelected(card);
          syncSelectedActions();
          return;
        }
        try {
          await setNotificationRead(card);
        } catch (error) {
          console.error('[Doke][notificacoes] Falha ao persistir leitura antes da navegação.', error);
        }
        const primaryAction = card.querySelector('[data-notification-action]');
        const href = primaryAction?.dataset.notificationTarget;
        if (href) navigateTo(href);
      });
    };

    const renderNotificationItems = (items) => {
      if (signal.aborted) return false;
      const group = getCanonicalTodayGroup();
      if (!group) return false;

      root.querySelectorAll('[data-local-notification="true"]').forEach((card) => card.remove());
      localCards.length = 0;

      const insertionAnchor = group.firstChild;
      (Array.isArray(items) ? items : [])
        .filter((notification) => !notification.dismissed)
        .slice()
        .forEach((notification) => {
          const card = renderLocalNotificationCard(notification);
          group.insertBefore(card, insertionAnchor);
          localCards.push(card);
          bindNotificationCard(card);
        });

      if (!localCards.length) group.remove();

      refreshCards().forEach(bindNotificationCard);
      updatéUnread();
      updatéStats();
      applyFilter(currentFilter, currentTimeFilter);
      syncSelectedActions();
      ensureBanNotificationCountdown();
      return true;
    };

    const commitNotificationItems = (items, fence = null) => {
      if (signal.aborted) return false;
      const center = getNotificationCenter();
      if (!center) return renderNotificationItems(items);
      // replace dispatches synchronously; the explicit render below is the single owner.
      committingNotificationItems = true;
      try {
        const snapshot = center.replace(Array.isArray(items) ? items : [], fence ? { fence } : {});
        return renderNotificationItems(snapshot.items);
      } finally {
        committingNotificationItems = false;
      }
    };

    const getNotificationsAccount = () => String(window.Doke?.session?.getCurrentUser?.()?.id || '');

    const refreshLocalNotifications = () => {
      const account = notificationsAccount;
      const revision = notificationsAccountRevision;
      if (signal.aborted || !notificationsAccessAllowed || !account) return Promise.resolve(false);

      const request = ++notificationsRequest;
      const current = () => !signal.aborted && notificationsAccessAllowed
        && revision === notificationsAccountRevision && request === notificationsRequest
        && account === getNotificationsAccount();
      const service = getNotificationsService();
      const fence = getNotificationCenter()?.createFence?.() || null;
      const hasItems = refreshCards().some((card) => card.dataset.dismissed !== 'true');
      const setState = (state) => window.Doke?.experience?.states?.set?.(root, state);
      setState(hasItems ? 'refreshing' : 'loading');
      hydration?.syncError(false);
      if (!hasItems) {
        hydration?.hideEmpties();
        hydration?.syncSkeleton(!hydration.isHydrating() || hydration.usesSkeleton());
      }

      // Only an explicit successful list establishes that this account has no items.
      return Promise.resolve().then(() => {
        if (typeof service?.list !== 'function') throw new Error('Serviço de notificações indisponível.');
        return service.list({ dismissed: false, currentUser: true, requireConfirmedList: true });
      }).then((items) => {
        if (!current()) return false;
        if (!Array.isArray(items)) throw new Error('Resposta de notificações inválida.');
        if (fence && !getNotificationCenter()?.isFenceCurrent?.(fence)) return false;
        notificationCenterFence = fence;
        notificationsHydrationLocalReady = true;
        hydration?.syncError(false);
        if (!commitNotificationItems(items, fence)) return false;
        hydration?.syncSkeleton(false);
        hydration?.mark('local-notifications');
        // The document hydration can already have ended in error. The
        // confirmed account-scoped response still owns the live list state.
        hydration?.syncReady(true);
        syncEmptyState();
        setState(hasVisibleNotificationCards() ? 'ready' : 'empty');
        return true;
      }).catch((error) => {
        if (!current()) return false;
        if (hasItems) {
          setState('ready');
          hydration?.syncError(true);
          return false;
        }
        notificationsHydrationLocalReady = false;
        setState('error');
        hydration?.syncSkeleton(false);
        if (hydration?.isHydrating()) hydration.error(error, { source: 'notifications-service' });
        else {
          hydration?.hideEmpties();
          hydration?.syncError(true);
        }
        return false;
      });
    };

    const authorizeNotifications = () => {
      const revision = ++notificationsAccountRevision;
      const nextAccount = getNotificationsAccount();
      notificationsAccessAllowed = false;
      if (notificationsAccount !== nextAccount) {
        notificationsHydrationLocalReady = false;
        notificationCenterFence = null;
        root.querySelectorAll('[data-local-notification="true"]').forEach((card) => card.remove());
        localCards.length = 0;
        refreshCards();
        updatéUnread();
        updatéStats();
        syncEmptyState(false);
        hydration?.syncError(false);
        hydration?.syncReady(false);
        hydration?.syncSkeleton(true);
      }
      notificationsAccount = nextAccount;
      const accountAccess = window.Doke?.services?.accountAccess;
      if (!accountAccess?.guardPage) {
        hydration?.error(new Error('Serviço de autenticação indisponível.'), { source: 'notifications-account-access' });
        hydration?.syncSkeleton(false);
        return Promise.resolve(false);
      }
      return accountAccess.guardPage({
        name: 'notifications-account-access',
        source: 'notificacoes.html'
      }).then((access) => {
        if (signal.aborted || revision !== notificationsAccountRevision) return false;
        if (!access?.allowed || !nextAccount || nextAccount !== getNotificationsAccount()) return false;
        notificationsAccessAllowed = true;
        hydration?.mark('auth');
        return refreshLocalNotifications();
      }).catch((error) => {
        if (signal.aborted || revision !== notificationsAccountRevision) return false;
        hydration?.syncSkeleton(false);
        hydration?.error(error, { source: 'notifications-account-access' });
        return false;
      });
    };
    document.addEventListener('doke:auth-session-change', authorizeNotifications, { signal });
    document.addEventListener('doke:page-hydration-ready', (event) => {
      if (event.detail?.page !== 'notificacoes') return;
      applyFilter(currentFilter, currentTimeFilter);
    }, { signal });

    const syncContextPanelHost = () => {
      if (!headerControls) return;
      [filtersPanel].filter(Boolean).forEach((panel) => {
        if (panel.parentElement !== headerControls) headerControls.appendChild(panel);
      });
    };

    const revealContextPanel = () => {
      if (!headerControls || !window.matchMedia('(max-width: 760px)').matches) return;
      if (document.body.classList.contains('doke-mobile-shell-mounted')) return;
      window.requestAnimationFrame(() => {
        headerControls.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
    };

    if (pageTitle) pageTitle.textContent = 'Notificações';

    const setSearchExpanded = (expanded) => {
      root.classList.toggle('is-search-open', expanded);
      mobileSearchToggle?.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    };

    const closeContextMenu = ({ restoreFocus = false } = {}) => {
      refreshCards().forEach((card) => {
        if (!card.classList.contains('is-context-open')) return;
        const toggle = card.querySelector('.notification-card__context-toggle');
        const actions = card.querySelector('.notification-card__context-actions');
        if (actions?.hasAttribute('popover')) actions.hidePopover();
        if (actions) actions.hidden = true;
        card.classList.remove('is-context-open');
        toggle?.setAttribute('aria-expanded', 'false');
        if (restoreFocus) toggle?.focus();
      });
    };

    const openContextMenu = (card) => {
      closeContextMenu();
      const toggle = card.querySelector('.notification-card__context-toggle');
      const actions = card.querySelector('.notification-card__context-actions');
      card.classList.add('is-context-open');
      toggle.setAttribute('aria-expanded', 'true');
      actions.hidden = false;
      if (actions.hasAttribute('popover')) actions.showPopover({ source: toggle });
      actions.querySelector('button:not([hidden])')?.focus();
    };

    const selectableCardInteractiveSelector = 'a, button, input, textarea, select, summary, [role="button"]';

    refreshCards().forEach((card) => {
      card.classList.add('doke-selectable-card');
      if (!card.hasAttribute('tabindex')) card.tabIndex = 0;
      syncReadControls(card);
    });

    const setCardSelected = (card, selected) => {
      if (!card) return;
      card.classList.toggle('is-selected', selected);
      if (selectionEnabled) card.setAttribute('aria-selected', String(selected));
    };

    const toggleCardSelected = (card) => {
      if (!card) return;
      setCardSelected(card, !card.classList.contains('is-selected'));
    };

    const selectedCards = () => refreshCards().filter((card) => card.classList.contains('is-selected') && card.dataset.dismissed !== 'true');

    const setToggleExpanded = (toggles, expanded) => {
      toggles.forEach((toggle) => {
        toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        toggle.classList.toggle('is-active', expanded);
      });
    };

    const closeFiltersPanel = () => {
      if (!filtersPanel) return;
      const restoreFocus = !filtersPanel.hidden && filtersPanel.contains(document.activeElement);
      filtersPanel.hidden = true;
      setToggleExpanded(filtersToggles, false);
      syncHeaderControls();
      if (restoreFocus && filtersReturnFocus?.isConnected && filtersReturnFocus.getClientRects().length) {
        filtersReturnFocus.focus({ preventScroll: true });
      }
    };

    const closeSelectPanel = () => {
      if (!selectionBar) return;
      selectionBar.hidden = true;
      selectionBar.setAttribute('hidden', '');
      setToggleExpanded(selectToggles, false);
      if (selectionEnabled) setSelectionEnabled(false);
      syncHeaderControls();
    };

    const openSelectPanel = () => {
      if (!selectionBar) return;
      selectionBar.hidden = false;
      setToggleExpanded(selectToggles, true);
      closeFiltersPanel();
      setSelectionEnabled(true);
      syncHeaderControls();
      syncSelectedActions();
    };

    const clearSelection = () => {
      refreshCards().forEach((card) => setCardSelected(card, false));
    };

    const syncSelectedActions = () => {
      refreshCards().forEach((card) => {
        if (selectionEnabled) {
          card.setAttribute('role', 'option');
          card.setAttribute('aria-selected', String(card.classList.contains('is-selected')));
        } else {
          card.removeAttribute('role');
          card.removeAttribute('aria-selected');
        }
      });

      const selected = selectedCards();
      const count = selected.length;
      const hasConversation = selected.some((card) => (card.dataset.catégory || '').split(/\s+/).includes('messages'));
      const visible = refreshCards().filter((card) => !card.hidden && card.dataset.dismissed !== 'true').length;
      if (selectSummary) selectSummary.textContent = count ? `${count} selecionada${count === 1 ? '' : 's'}` : 'Toque nas notificações';
      if (selectAllButton) selectAllButton.hidden = count >= visible;
      if (openSelectedButton) openSelectedButton.hidden = count === 0;
      if (openChatSelectedButton) openChatSelectedButton.hidden = count === 0 || !hasConversation;
    };

    const setSelectionEnabled = (enabled) => {
      selectionEnabled = enabled;
      root.classList.toggle('is-selection-mode', enabled);
      if (enabled) {
        notificationsList?.setAttribute('role', 'listbox');
        notificationsList?.setAttribute('aria-multiselectable', 'true');
      } else {
        notificationsList?.removeAttribute('role');
        notificationsList?.removeAttribute('aria-multiselectable');
      }
      setToggleExpanded(selectToggles, enabled);
      if (!enabled) clearSelection();
      syncSelectedActions();
      syncHeaderControls();
    };

    const closeSettingsPanel = () => {
      if (!settingsPanel) return;
      settingsPanel.hidden = true;
      settingsToggle?.setAttribute('aria-expanded', 'false');
    };

    const openFiltersPanel = () => {
      if (!filtersPanel) return;
      filtersReturnFocus = [document.activeElement, ...filtersToggles, document.querySelector('[data-shell-filter]')].find((node) => (
        node?.matches?.('[data-notifications-filters-toggle], [data-shell-filter]')
        && node.isConnected && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden'
      )) || null;
      syncContextPanelHost();
      filtersPanel.hidden = false;
      setToggleExpanded(filtersToggles, true);
      closeSelectPanel();
      closeSettingsPanel();
      syncHeaderControls();
      revealContextPanel();
    };

    const openSettingsPanel = () => {
      if (!settingsPanel) return;
      settingsPanel.hidden = false;
      settingsToggle?.setAttribute('aria-expanded', 'true');
      const prefs = window.DokeInAppNotifications?.getPreferences?.() || {};
      settingsPanel.querySelectorAll('[data-notification-pref]').forEach((input) => { input.checked = prefs[input.dataset.notificationPref] !== false; });
      if (priorityMin) priorityMin.value = prefs.priorityMin || 'silent';
      if (mutedScopes && mutedScopesList) {
        const scopes = Array.isArray(prefs.mutedScopes) ? prefs.mutedScopes : [];
        mutedScopes.hidden = scopes.length === 0;
        mutedScopesList.innerHTML = scopes.map((scope) => `<button class="doke-chip doke-btn" type="button" data-notification-unmute-scope="${escapeHtml(scope)}">${escapeHtml(prefs.mutedScopeLabels?.[scope] || scope)} <span aria-hidden="true">×</span></button>`).join('');
      }
      closeFiltersPanel();
    };

    const updatéUnread = () => {
      const count = [...root.querySelectorAll('.notification-card.is-unread')].filter((card) => card.dataset.dismissed !== 'true').length;
      countNodes.forEach((node) => { node.textContent = String(count); });
    };

    const updatéStats = () => {
      const activeCards = refreshCards().filter((card) => card.dataset.dismissed !== 'true');
      const all = activeCards.length;
      const unread = activeCards.filter((card) => card.classList.contains('is-unread')).length;
      const countBy = (token) => activeCards.filter((card) => (card.dataset.catégory || '').split(/\s+/).includes(token)).length;
      if (statNodes.all) statNodes.all.textContent = String(all);
      if (statNodes.unread) statNodes.unread.textContent = String(unread);
      if (statNodes.orders) statNodes.orders.textContent = String(countBy('orders'));
      if (statNodes.messages) statNodes.messages.textContent = String(countBy('messages'));
      if (statNodes.ads) statNodes.ads.textContent = String(countBy('ads'));
      if (statNodes.social) statNodes.social.textContent = String(countBy('social'));
      if (filterCountNodes.all) filterCountNodes.all.textContent = String(all);
      if (filterCountNodes.unread) filterCountNodes.unread.textContent = String(unread);
      if (filterCountNodes.orders) filterCountNodes.orders.textContent = String(countBy('orders'));
      if (filterCountNodes.messages) filterCountNodes.messages.textContent = String(countBy('messages'));
      if (filterCountNodes.ads) filterCountNodes.ads.textContent = String(countBy('ads'));
      if (filterCountNodes.payments) filterCountNodes.payments.textContent = String(countBy('payments'));
      if (filterCountNodes.social) filterCountNodes.social.textContent = String(countBy('social'));
    };

    const updatéActiveChip = () => {
      const activeButton = root.querySelector('[data-filter].is-active');
      const activeTimeButton = root.querySelector('[data-time-filter].is-active');
      const label = activeButton?.textContent?.trim() || 'Todas';
      const timeLabel = activeTimeButton?.textContent?.trim() || 'Tudo';
      const showTypeChip = currentFilter !== 'all';
      const showTimeChip = currentTimeFilter !== 'all';
      if (activeChip) {
        activeChip.textContent = label;
        activeChip.hidden = !showTypeChip;
      }
      if (activeTimeChip) {
        activeTimeChip.textContent = timeLabel;
        activeTimeChip.hidden = !showTimeChip;
      }
      if (clearFilterButton) clearFilterButton.hidden = !(showTypeChip || showTimeChip);
      syncHeaderControls();
    };

    const syncHeaderControls = () => {
      const showStatusStack = Boolean(
        (activeChip && !activeChip.hidden)
        || (activeTimeChip && !activeTimeChip.hidden)
        || (clearFilterButton && !clearFilterButton.hidden)
      );
      if (filterStatusStack) filterStatusStack.hidden = !showStatusStack && (!filtersPanel || filtersPanel.hidden);
      const hasOpenPanel = Boolean(
        (filtersPanel && !filtersPanel.hidden)
      );
      const showControls = Boolean(hasOpenPanel || showStatusStack);
      if (headerControls) headerControls.hidden = !showControls;
      document.body.classList.toggle('has-notifications-action-panel-open', hasOpenPanel);
      root.classList.toggle('has-action-panel-open', hasOpenPanel);
    };

    const toggleFiltersPanel = () => {
      const willOpen = !filtersPanel || filtersPanel.hidden;
      closeFiltersPanel();
      closeSelectPanel();
      if (willOpen) openFiltersPanel();
      return willOpen;
    };

    const toggleSelectPanel = () => {
      const willOpen = !selectionBar || selectionBar.hidden;
      closeFiltersPanel();
      if (willOpen) {
        openSelectPanel();
      } else {
        setSelectionEnabled(false);
        closeSelectPanel();
      }
      return willOpen;
    };

    window.DokeNotificationsPanels = {
      openFilters: openFiltersPanel,
      closeFilters: closeFiltersPanel,
      toggleFilters: toggleFiltersPanel,
      openSelect: openSelectPanel,
      closeSelect: closeSelectPanel,
      toggleSelect: toggleSelectPanel
    };

    const hasVisibleNotificationCards = () => refreshCards().some((card) => {
      if (!card || card.dataset.dismissed === 'true' || card.hidden) return false;
      const group = card.closest('.notifications-group');
      return !group || !group.hidden;
    });

    const syncEmptyState = (hasVisibleNotification = hasVisibleNotificationCards()) => {
      if (!empty) return;
      const hasVisible = Boolean(hasVisibleNotification || hasVisibleNotificationCards());

      const canShowEmpty = notificationsHydrationLocalReady;
      if (canShowEmpty) hydration?.syncEmpty({ hasItems: hasVisible });
      else hydration?.hideEmpties();
      const showEmpty = canShowEmpty && !hasVisible;
      root.classList.toggle('has-visible-notifications', hasVisible);
      root.classList.toggle('has-no-visible-notifications', showEmpty);
      empty.hidden = !showEmpty;
      empty.classList.toggle('is-hidden', !showEmpty);
      empty.setAttribute('aria-hidden', showEmpty ? 'false' : 'true');
    };

    const applyFilter = (filter = currentFilter, timeFilter = currentTimeFilter) => {
      currentFilter = filter;
      currentTimeFilter = timeFilter;
      buttons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.filter === currentFilter)));
      timeButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.timeFilter === currentTimeFilter)));
      const query = (searchInputs.find((input) => (input.value || '').trim())?.value || '').trim().toLowerCase();
      let visible = 0;

      const matchTimeWindow = (card) => {
        if (timeFilter === 'all') return true;
        const ageRaw = card.dataset.age || '';
        const value = Number.parseInt(ageRaw, 10);
        if (Number.isNaN(value)) return true;
        if (ageRaw.endsWith('m')) return timeFilter === '1h' ? value <= 60 : timeFilter === '24h' ? value <= 1440 : value <= 10080;
        if (ageRaw.endsWith('h')) return timeFilter === '1h' ? value <= 1 : timeFilter === '24h' ? value <= 24 : value <= 168;
        if (ageRaw.endsWith('d')) return timeFilter === '7d' ? value <= 7 : false;
        return true;
      };

      refreshCards().forEach((card) => {
        const tokens = (card.dataset.catégory || '').split(/\s+/);
        const text = card.textContent.toLowerCase();
        const matchFilter = filter === 'all' || tokens.includes(filter);
        const matchSearch = !query || text.includes(query);
        const matchTime = matchTimeWindow(card);
        const dismissed = card.dataset.dismissed === 'true';
        const match = !dismissed && matchFilter && matchSearch && matchTime;
        card.hidden = !match;
        if (match) visible += 1;
      });

      root.querySelectorAll('.notifications-group').forEach((group) => {
        const hasVisibleCard = [...group.querySelectorAll('.notification-card')].some((card) => !card.hidden);
        group.hidden = !hasVisibleCard;
      });

      syncEmptyState(visible > 0);
      window.requestAnimationFrame?.(() => syncEmptyState()) || syncEmptyState();
      updatéActiveChip();
    };

    buttons.forEach((button) => button.addEventListener('click', () => {
      buttons.forEach((item) => item.classList.remove('is-active'));
      button.classList.add('is-active');
      applyFilter(button.dataset.filter || 'all', currentTimeFilter);
      if (mobileSearchQuery.matches) closeFiltersPanel();
    }));

    timeButtons.forEach((button) => button.addEventListener('click', () => {
      timeButtons.forEach((item) => item.classList.remove('is-active'));
      button.classList.add('is-active');
      applyFilter(currentFilter, button.dataset.timeFilter || 'all');
      if (mobileSearchQuery.matches) closeFiltersPanel();
    }));

    filtersToggles.forEach((toggle) => toggle.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      toggleFiltersPanel();
    }));

    selectToggles.forEach((toggle) => toggle.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      toggleSelectPanel();
    }));

    root.querySelectorAll('[data-doke-panel-close]').forEach((button) => {
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        closeFiltersPanel();
        closeSelectPanel();
      });
    });

    selectAllButton?.addEventListener('click', () => {
      refreshCards().forEach((card) => {
        if (card.dataset.dismissed !== 'true' && !card.hidden) setCardSelected(card, true);
      });
      syncSelectedActions();
    });

    settingsToggle?.addEventListener('click', () => {
      if (!settingsPanel) return;
      if (settingsPanel.hidden) openSettingsPanel();
      else closeSettingsPanel();
    }, { signal });

    settingsClose?.addEventListener('click', closeSettingsPanel);

    settingsReset?.addEventListener('click', () => {
      settingsPanel?.querySelectorAll('[data-notification-pref]').forEach((input) => { input.checked = !['dndEnabled'].includes(input.dataset.notificationPref); });
      if (priorityMin) priorityMin.value = 'silent';
      if (dndDuration) dndDuration.value = '60';
    });

    settingsSave?.addEventListener('click', () => {
      if (!settingsPanel) return;
      const nextPrefs = {};
      settingsPanel.querySelectorAll('[data-notification-pref]').forEach((input) => { nextPrefs[input.dataset.notificationPref] = input.checked; });
      nextPrefs.priorityMin = priorityMin?.value || 'silent';
      if (nextPrefs.dndEnabled) nextPrefs.dndUntil = Date.now() + (Number(dndDuration?.value || 60) * 60000);
      else nextPrefs.dndUntil = 0;
      window.DokeInAppNotifications?.setPreferences?.(nextPrefs);
      const existing = settingsPanel.querySelector('.notifications-settings-feedback');
      if (existing) existing.remove();
      const feedback = document.createElement('div');
      feedback.className = 'notifications-settings-feedback';
      feedback.textContent = 'Preferências salvas.';
      settingsPanel.querySelector('.notifications-settings-panel__footer')?.prepend(feedback);
      window.setTimeout(() => {
        feedback.remove();
        closeSettingsPanel();
      }, 1200);
    });

    settingsPanel?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-notification-unmute-scope]');
      if (!button) return;
      window.DokeInAppNotifications?.unmuteScope?.(button.dataset.notificationUnmuteScope || '');
      button.remove();
      if (mutedScopes && mutedScopesList && !mutedScopesList.children.length) mutedScopes.hidden = true;
    });

    document.addEventListener('doke:notification-center-changed', (event) => {
      if (committingNotificationItems) return;
      const center = getNotificationCenter();
      if (center && notificationsAccessAllowed && notificationsHydrationLocalReady
        && notificationsAccount === getNotificationsAccount()) {
        const snapshot = center.getSnapshot();
        const freshness = event.detail?.freshness;
        const unconfirmedEmpty = !snapshot.items.length && (freshness === 'DEGRADED' || freshness === 'STALE');
        if (!unconfirmedEmpty && center.isFenceCurrent?.(notificationCenterFence)) {
          renderNotificationItems(snapshot.items);
        }
      }
    }, { signal });

    root.querySelectorAll('[data-notifications-clear-filter]').forEach((button) => button.addEventListener('click', () => {
      const allButton = root.querySelector('[data-filter="all"]');
      const allTimeButton = root.querySelector('[data-time-filter="all"]');
      if (allButton) { buttons.forEach((item) => item.classList.remove('is-active')); allButton.classList.add('is-active'); }
      if (allTimeButton) { timeButtons.forEach((item) => item.classList.remove('is-active')); allTimeButton.classList.add('is-active'); }
      applyFilter('all', 'all');
      closeFiltersPanel();
    }));

    const syncSearchInputs = (source) => {
      const value = source?.value || '';
      searchInputs.forEach((input) => {
        if (input !== source) input.value = value;
      });
    };

    searchInputs.forEach((input) => {
      input.addEventListener('input', () => {
        syncSearchInputs(input);
        applyFilter(currentFilter, currentTimeFilter);
      });

      input.addEventListener('focus', () => {
        setSearchExpanded(true);
      });
    });

    searchForms.forEach((form) => {
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (mobileSearchQuery.matches && !root.classList.contains('is-search-open')) {
          setSearchExpanded(true);
          searchInputs.at(-1)?.focus();
          return;
        }
        applyFilter(currentFilter, currentTimeFilter);
      });
    });

    mobileSearchToggle?.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      setSearchExpanded(true);
      window.setTimeout(() => searchInputs.at(-1)?.focus(), 0);
    });

    searchCloseButtons.forEach((button) => button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      searchInputs.forEach((input) => {
        input.value = '';
        input.blur();
      });
      setSearchExpanded(false);
      applyFilter(currentFilter, currentTimeFilter);
    }));

    const getPrimaryHref = (card) => card?.querySelector('[data-notification-action]')?.dataset.notificationTarget || '';

    const openSelectedCard = (preferredToken = '') => {
      const selected = selectedCards();
      const target = preferredToken
        ? selected.find((card) => (card.dataset.catégory || '').split(/\s+/).includes(preferredToken))
        : selected.find(Boolean);

      const href = getPrimaryHref(target);
      if (href) navigateTo(href);
    };

    openSelectedButton?.addEventListener('click', () => {
      openSelectedCard('orders');
    });

    openChatSelectedButton?.addEventListener('click', () => {
      openSelectedCard('messages');
    });


    let notificationMenuSequence = 0;
    const bindContextActions = (card) => {
      if (!card.querySelector('.notification-card__context-actions')) {
        const actions = document.createElement('div');
        actions.className = 'notification-card__context-actions doke-menu doke-menu-surface';
        actions.id = `notification-actions-${++notificationMenuSequence}`;
        actions.hidden = true;
        actions.innerHTML = `
          <button class="doke-menu__item doke-chat-menu__item" type="button" data-chat-menu-action="unread" data-mark-read><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 9.2 17 19 7.5"></path></svg><span>Marcar como lida</span></button>
          <button class="doke-menu__item doke-chat-menu__item" type="button" data-chat-menu-action="profile" data-context-action="select"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"></rect><path d="m8.5 12 2.5 2.5 4.5-5"></path></svg><span>Selecionar</span></button>
          <button class="doke-menu__item doke-chat-menu__item doke-menu__item--danger" type="button" data-chat-menu-action="remove" data-context-action="delete"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M9 7V5h6v2M7 7l1 12h8l1-12"></path></svg><span>Dispensar</span></button>
        `;

        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'notification-card__context-toggle doke-icon-btn doke-icon-btn--flat doke-more-button';
        toggle.setAttribute('aria-label', 'Mais ações da notificação');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-controls', actions.id);
        toggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
        if (typeof actions.showPopover === 'function' && CSS.supports('position-area', 'block-end span-inline-start')) {
          actions.setAttribute('popover', 'manual');
          toggle.setAttribute('popovertarget', actions.id);
        }
        toggle.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (card.classList.contains('is-context-open')) closeContextMenu();
          else openContextMenu(card);
        });
        card.append(toggle, actions);

        actions.addEventListener('click', (event) => event.stopPropagation());
        actions.querySelector('[data-mark-read]').addEventListener('click', () => {
          closeContextMenu({ restoreFocus: true });
          setNotificationRead(card).catch((error) => {
            console.error('[Doke][notificacoes] Falha ao persistir leitura.', error);
          });
        });

        actions.querySelector('[data-context-action="select"]')?.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          setSelectionEnabled(true);
          openSelectPanel();
          toggleCardSelected(card);
          if (!selectedCards().length) {
            setSelectionEnabled(false);
            closeSelectPanel();
          }
          syncSelectedActions();
          closeContextMenu();
        });

        actions.querySelector('[data-context-action="delete"]')?.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          closeContextMenu({ restoreFocus: true });
          dismissNotificationCard(card);
        });
      }

      card.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        openContextMenu(card);
      });

      card.addEventListener('keydown', (event) => {
        if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
        event.preventDefault();
        openContextMenu(card);
      });

      card.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        longPressTimer = window.setTimeout(() => {
          openContextMenu(card);
        }, 450);
      });

      ['pointerup', 'pointerleave', 'pointercancel', 'pointermove'].forEach((eventName) => {
        card.addEventListener(eventName, () => {
          if (longPressTimer) {
            window.clearTimeout(longPressTimer);
            longPressTimer = null;
          }
        });
      });
    };

    document.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      if (mobileSearchQuery.matches && root.classList.contains('is-search-open')) {
        const clickedInsideSearch = target.closest('.notifications-page-header__search');
        if (!clickedInsideSearch && !(searchInput?.value || '').trim()) setSearchExpanded(false);
      }

      if (settingsPanel && !settingsPanel.hidden) {
        const clickedInsideSettings = target.closest('[data-notifications-settings-panel]');
        const clickedSettingsToggle = target.closest('[data-notifications-settings-toggle]');
        if (!clickedInsideSettings && !clickedSettingsToggle) closeSettingsPanel();
      }

      if (filtersPanel && !filtersPanel.hidden) {
        const clickedInsideFilters = target.closest('[data-notifications-filters-panel]');
        const clickedFiltersToggle = target.closest('[data-notifications-filters-toggle], [data-shell-filter]');
        if (!clickedInsideFilters && !clickedFiltersToggle) closeFiltersPanel();
      }

      if (selectionBar && !selectionBar.hidden) {
        const clickedInsideSelect = target.closest('[data-notifications-selection-bar]');
        const clickedSelectToggle = target.closest('[data-notifications-select-toggle], [data-shell-select]');
        if (!clickedInsideSelect && !clickedSelectToggle && !target.closest('.notification-card')) {
          closeSelectPanel();
          setSelectionEnabled(false);
        }
      }

      if (!target.closest('.notification-card__context-actions, .notification-card__context-toggle')) closeContextMenu();
    }, { signal });

    root.addEventListener('focusout', (event) => {
      const card = event.target.closest?.('.notification-card.is-context-open');
      if (card && event.relatedTarget && !card.contains(event.relatedTarget)) closeContextMenu();
    }, { signal });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (root.querySelector('.notification-card.is-context-open')) {
        closeContextMenu({ restoreFocus: true });
        return;
      }
      setSearchExpanded(false);
      closeSettingsPanel();
      closeFiltersPanel();
      closeSelectPanel();
      setSelectionEnabled(false);
      closeContextMenu();
    }, { signal });

    syncContextPanelHost();
    refreshCards().forEach(bindNotificationCard);
    authorizeNotifications();
    const refreshAfterDomainEvent = () => {
      window.Doke?.experience?.cache?.invalidatePrefix?.('notifications:');
      refreshLocalNotifications();
    };
    document.addEventListener('doke:notification-created', refreshAfterDomainEvent, { signal });
    document.addEventListener('doke:order-created', refreshAfterDomainEvent, { signal });
    document.addEventListener('doke:message-sent', refreshAfterDomainEvent, { signal });
    const panelsApi = window.DokeNotificationsPanels;
    window.DokeCleanupNotifications = () => {
      drawerController.abort();
      if (banCountdownTimer) window.clearInterval(banCountdownTimer);
      banCountdownTimer = 0;
      closeContextMenu();
      document.body.classList.remove('has-notifications-action-panel-open');
      if (window.DokeNotificationsPanels === panelsApi) delete window.DokeNotificationsPanels;
    };
    document.addEventListener('doke:route-leaving', window.DokeCleanupNotifications, { once: true, signal });
    window.addEventListener('pagehide', (event) => {
      if (!event.persisted) window.DokeCleanupNotifications();
    }, { signal });
    updatéUnread();
    updatéStats();
    applyFilter('all', 'all');
    syncHeaderControls();
  };

  window.DokeInitNotifications = initNotifications;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initNotifications, { once: true }); else initNotifications();
})();


(() => {
  const initInternalMobileHeaderMenu = () => {
    const toggle = document.querySelector('[data-internal-mobile-menu-toggle]');
    const menu = document.querySelector('[data-internal-mobile-menu]');
    if (!toggle || !menu || toggle.dataset.bound === 'true') return;
    toggle.dataset.bound = 'true';

    const close = () => {
      menu.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
    };

    toggle.addEventListener('click', (event) => {
      event.stopPropagation();
      const willOpen = menu.hidden;
      menu.hidden = !willOpen;
      toggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });

    menu.addEventListener('click', (event) => event.stopPropagation());

    document.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('[data-internal-mobile-menu]') || target.closest('[data-internal-mobile-menu-toggle]')) return;
      close();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') close();
    });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initInternalMobileHeaderMenu, { once: true });
  } else {
    initInternalMobileHeaderMenu();
  }
})();
