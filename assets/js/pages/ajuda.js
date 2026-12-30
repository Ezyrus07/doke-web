(() => {
  // Um link pode levar direto a uma resposta: ela já chega aberta.
  const showRequested = () => {
    const target = document.getElementById(window.location.hash.slice(1));
    if (!target?.closest('[data-help-center]')) return;
    if (target.matches('details')) target.open = true;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  window.addEventListener('hashchange', showRequested);

  const initHelpCenter = () => {
    const root = document.querySelector('[data-help-center]');
    if (!root || root.dataset.ready === 'true') return;
    root.dataset.ready = 'true';

    window.DokeHomeDrawer?.create?.()();

    const filters = [...root.querySelectorAll('[data-help-filter]')];
    const faqList = root.querySelector('.help-faq__list');
    const search = root.querySelector('[data-help-search]');
    const faqItems = [...root.querySelectorAll('[data-help-faq]')];
    const empty = document.createElement('div');
    empty.className = 'help-empty-state content-surface doke-empty-state doke-list-state';
    empty.textContent = 'Nenhum resultado encontrado. Tente buscar por outro termo ou abra um chamado com o suporte.';
    empty.hidden = true;
    empty.dataset.listState = 'empty';
    empty.setAttribute('role', 'status');
    empty.setAttribute('aria-live', 'polite');
    faqList?.appendChild(empty);

    let activeCategory = 'all';

    const normalize = (value) => String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();

    const applyFilter = () => {
      const term = normalize(search?.value);
      let visibleCount = 0;

      faqItems.forEach((card) => {
        const category = card.dataset.helpCategory || 'all';
        const text = normalize(card.textContent);
        const matchesCategory = activeCategory === 'all' || category === activeCategory;
        const matchesSearch = !term || text.includes(term);
        const visible = matchesCategory && matchesSearch;
        card.hidden = !visible;
        if (visible) visibleCount += 1;
      });

      empty.hidden = visibleCount !== 0;
    };

    filters.forEach((button) => {
      button.addEventListener('click', () => {
        activeCategory = button.dataset.helpFilter || 'all';
        filters.forEach((item) => {
          const active = item === button;
          item.classList.toggle('is-active', active);
          item.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        applyFilter();
      });
    });

    const searchForm = root.querySelector('[data-help-search-form]');

    searchForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      applyFilter();
    });

    search?.addEventListener('input', applyFilter);

    faqItems.forEach((details) => {
      details.addEventListener('toggle', () => {
        if (!details.open) return;
        faqItems.forEach((item) => {
          if (item !== details) item.open = false;
        });
      });
    });

    showRequested();


    const supportExperience = window.Doke?.supportHelpExperience;
    const ticketModal = document.querySelector('[data-help-ticket-modal]');
    const ticketForm = document.querySelector('[data-help-ticket-form]');
    const ticketSubmit = document.querySelector('[data-help-ticket-submit]');
    const ticketFeedback = document.querySelector('[data-help-ticket-feedback]');
    const openTicketButtons = [...document.querySelectorAll('[data-help-open-ticket]')];
    const listTicketButtons = [...document.querySelectorAll('[data-help-list-tickets]')];
    const closeTicketButtons = [...document.querySelectorAll('[data-help-ticket-close]')];
    let lastTicketTrigger = null;
    let draftTimer = 0;

    const notifySupport = (title, body, category = 'support') => {
      const toast = window.Doke?.operationalEventToast;
      if (toast?.notify) {
        toast.notify({
          id: `support-${Date.now()}`,
          category,
          title,
          body,
          createdAt: new Date().toISOString()
        });
      }
    };

    const readTicketPayload = () => {
      if (!ticketForm) return {};
      const data = new FormData(ticketForm);
      return {
        subject: String(data.get('subject') || '').trim(),
        category: String(data.get('category') || '').trim(),
        message: String(data.get('message') || '').trim()
      };
    };

    // O seletor padrão só atualiza o texto quando o campo avisa que mudou.
    const syncCategory = () => ticketForm?.elements.namedItem('category')?.dispatchEvent(new Event('change'));

    const restoreTicketDraft = () => {
      const draft = supportExperience?.readDraft?.();
      if (!draft || !ticketForm) return;
      ['subject', 'category', 'message'].forEach((name) => {
        const field = ticketForm.elements.namedItem(name);
        if (field && typeof draft[name] === 'string') field.value = draft[name];
      });
    };

    const persistTicketDraft = () => {
      window.clearTimeout(draftTimer);
      if (!supportExperience || !ticketForm) return;
      try { supportExperience.saveDraft(readTicketPayload()); } catch (error) {}
    };

    const saveTicketDraft = () => {
      window.clearTimeout(draftTimer);
      draftTimer = window.setTimeout(persistTicketDraft, 180);
    };

    const closeTicketModal = (keepDraft = true) => {
      if (!ticketModal?.open) return;
      if (keepDraft) persistTicketDraft();
      ticketModal.close();
    };

    // Sem conta o chamado não é aceito: avisa antes de a pessoa escrever tudo.
    const needsLogin = async () => {
      const api = window.DokeSupabase?.getClient?.();
      if (!api || (await api.auth.getSession()).data?.session) return false;
      window.DokeDialog?.askLogin('Entre na sua conta para falar com o suporte.');
      return true;
    };

    openTicketButtons.forEach((button) => {
      button.addEventListener('click', async () => {
        if (!ticketModal || ticketModal.open || await needsLogin() || ticketModal.open) return;
        lastTicketTrigger = button;
        restoreTicketDraft();
        window.DokeLiteSelect?.enhanceAll(ticketForm);
        syncCategory();
        ticketModal.showModal();
        document.body.classList.add('doke-system-dialog-open');
        button.setAttribute('aria-expanded', 'true');
        ticketForm.scrollTop = 0;
      });
    });

    closeTicketButtons.forEach((button) => {
      button.addEventListener('click', () => closeTicketModal());
    });
    ticketModal?.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeTicketModal();
    });
    let startedOnBackdrop = false;
    ticketModal?.addEventListener('pointerdown', (event) => {
      startedOnBackdrop = event.target === ticketModal;
    });
    ticketModal?.addEventListener('click', (event) => {
      if (startedOnBackdrop && event.target === ticketModal) closeTicketModal();
      startedOnBackdrop = false;
    });
    ticketModal?.addEventListener('close', () => {
      if (ticketModal.open) return;
      if (!document.querySelector('.doke-system-dialog[open], .doke-system-dialog:not(dialog):not([hidden])')) {
        document.body.classList.remove('doke-system-dialog-open');
      }
      if (lastTicketTrigger?.isConnected) {
        lastTicketTrigger.setAttribute('aria-expanded', 'false');
        lastTicketTrigger.focus({ preventScroll: true });
      }
      lastTicketTrigger = null;
    });

    ticketForm?.addEventListener('input', (event) => {
      if (event.target.getAttribute('aria-invalid') === 'true') {
        event.target.removeAttribute('aria-invalid');
        event.target.removeAttribute('aria-describedby');
      }
      saveTicketDraft();
    });
    ticketForm?.addEventListener('change', saveTicketDraft);
    ticketForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!supportExperience || supportExperience.isSubmitting?.()) return;
      const originalText = ticketSubmit?.textContent || 'Enviar chamado';
      window.clearTimeout(draftTimer);
      if (ticketFeedback) {
        ticketFeedback.textContent = '';
        delete ticketFeedback.dataset.state;
      }
      if (ticketSubmit) {
        ticketSubmit.disabled = true;
        ticketSubmit.setAttribute('aria-busy', 'true');
        ticketSubmit.textContent = 'Enviando chamado…';
      }
      try {
        const ticket = await supportExperience.submit(readTicketPayload());
        window.clearTimeout(draftTimer);
        ticketForm.reset();
        closeTicketModal(false);
        notifySupport('Chamado enviado', `Protocolo ${ticket.protocol || ticket.id || ticket.ticketId} criado com sucesso.`);
      } catch (error) {
        const message = window.KontratErrorText(error, 'Não foi possível enviar o chamado. Seu rascunho foi preservado.');
        if (ticketFeedback) {
          ticketFeedback.dataset.state = 'error';
          ticketFeedback.textContent = message;
        }
        const requiredField = [...ticketForm.querySelectorAll('[required]')].find((field) => !field.value.trim());
        if (requiredField && ticketModal?.open) {
          requiredField.setAttribute('aria-invalid', 'true');
          requiredField.setAttribute('aria-describedby', ticketFeedback.id);
          (requiredField.closest('[data-doke-select-root]')?.querySelector('.doke-select__trigger') || requiredField).focus();
        }
        notifySupport('Chamado não enviado', message);
      } finally {
        if (ticketSubmit) {
          ticketSubmit.disabled = false;
          ticketSubmit.removeAttribute('aria-busy');
          ticketSubmit.textContent = originalText;
        }
      }
    });

    listTicketButtons.forEach((button) => {
      button.addEventListener('click', async () => {
        if (!supportExperience || await needsLogin()) return;
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        try {
          const tickets = await supportExperience.listTickets();
          document.dispatchEvent(new CustomEvent('doke:support-tickets-loaded', { detail: { tickets: Array.isArray(tickets) ? tickets : [] } }));
          window.KontratSupportTickets?.showList(Array.isArray(tickets) ? tickets : []);
        } catch (error) {
          notifySupport('Histórico indisponível', window.KontratErrorText(error, 'Não foi possível consultar seus chamados.'));
        } finally {
          button.disabled = false;
          button.removeAttribute('aria-busy');
        }
      });
    });

    document.addEventListener('doke:route-leaving', () => {
      if (root.isConnected) closeTicketModal();
    }, { once: true });

    supportExperience?.init?.();

    // O aviso de resposta do suporte abre direto o chamado.
    const params = new URLSearchParams(window.location.search);
    const ticketId = params.get('chamado');
    if (ticketId) window.KontratSupportTickets?.open(ticketId).catch(window.KontratSupportTickets.showError);

    applyFilter();
  };

  window.DokeInitHelpCenter = initHelpCenter;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHelpCenter, { once: true });
  } else {
    initHelpCenter();
  }
})();
