(() => {
  'use strict';

  const instances = new WeakMap();
  const DAY_LABELS = Object.freeze({
    monday: 'Segunda',
    tuesday: 'Terça',
    wednesday: 'Quarta',
    thursday: 'Quinta',
    friday: 'Sexta',
    saturday: 'Sábado',
    sunday: 'Domingo'
  });

  const initServiceForm = () => {
    const Doke = window.Doke || (window.Doke = {});
    const core = Doke.formExperienceCore;
    const root = document.querySelector('[data-post-service-page]');
    const form = root?.querySelector('.post-service-form');
    if (!core || !root || !form) return null;
    if (instances.has(root)) return instances.get(root);

    const setState = core.createStateController({ boundary: root, bodyDatasetKey: 'serviceFormExperienceState' });
    const params = new URLSearchParams(window.location.search || '');
    const editId = String(params.get('edit') || params.get('serviceId') || '').trim();
    const editMode = Boolean(editId && (params.get('mode') === 'edit' || params.has('edit')));
    const store = core.createDraftStore({ prefix: editMode ? `doke.service-edit.${editId}.v1` : 'doke.service-draft.v2' });
    const mutations = core.createMutationGuard();


    const existingMediaRoot = root.querySelector('[data-existing-service-media]');
    const existingMediaList = root.querySelector('[data-existing-service-media-list]');
    const existingMediaCount = root.querySelector('[data-existing-service-media-count]');
    let existingImagesResolved = !editMode;

    const syncExistingImageDataset = () => {
      const primary = managedExistingImages[0] || '';
      if (primary) root.dataset.existingServiceImage = primary;
      else delete root.dataset.existingServiceImage;
      root.dataset.existingServiceImagesCount = String(managedExistingImages.length);
      const mainImageInput = root.querySelector('[data-main-service-image], [name="mainImage"]');
      if (mainImageInput) {
        const mustUpload = existingImagesResolved && !primary;
        mainImageInput.required = mustUpload;
        mainImageInput.toggleAttribute('required', mustUpload);
        mainImageInput.setCustomValidity('');
        mainImageInput.removeAttribute('aria-invalid');
        mainImageInput.closest('[data-upload-card], .post-service-upload-card')?.classList.remove('has-error');
      }
    };

    const renderExistingMedia = () => {
      syncExistingImageDataset();
      if (existingMediaRoot) existingMediaRoot.hidden = !editMode || !managedExistingImages.length;
      if (existingMediaCount) existingMediaCount.textContent = `${managedExistingImages.length} ${managedExistingImages.length === 1 ? 'imagem' : 'imagens'}`;
      if (!existingMediaList) return;
      existingMediaList.innerHTML = '';
      managedExistingImages.forEach((url, index) => {
        const item = document.createElement('article');
        item.className = 'post-service-existing-media__item';
        const image = document.createElement('img');
        image.className = 'post-service-existing-media__image';
        image.src = url;
        image.alt = index === 0 ? 'Imagem principal atual do anúncio' : `Imagem extra ${index} do anúncio`;
        const actions = document.createElement('div');
        actions.className = 'post-service-existing-media__actions';
        const label = document.createElement('span');
        label.className = 'post-service-existing-media__label';
        label.textContent = index === 0 ? 'Imagem principal' : `Imagem extra ${index}`;
        const buttons = document.createElement('div');
        buttons.className = 'post-service-existing-media__buttons';
        if (index > 0) {
          const primary = document.createElement('button');
          primary.type = 'button';
          primary.className = 'doke-btn doke-btn--ghost doke-btn--sm';
          primary.dataset.existingMediaPrimary = String(index);
          primary.textContent = 'Definir principal';
          buttons.appendChild(primary);
        }
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'doke-btn doke-btn--danger doke-btn--sm';
        remove.dataset.existingMediaRemove = String(index);
        remove.textContent = 'Remover';
        buttons.appendChild(remove);
        actions.appendChild(label);
        actions.appendChild(buttons);
        item.appendChild(image);
        item.appendChild(actions);
        existingMediaList.appendChild(item);
      });
      window.dispatchEvent(new CustomEvent('doke:service-media-changed', {
        detail: { images: managedExistingImages.slice(), primary: managedExistingImages[0] || '' }
      }));
    };
    let publishCompleted = false;
    let existingService = null;
    let managedExistingImages = [];
    let existingLoad = Promise.resolve(null);
    root.dataset.serviceEditMode = editMode ? 'true' : 'false';

    const serialize = () => {
      const values = {};
      [...form.elements].forEach((field) => {
        if (!field.name || field.type === 'file') return;
        if (field.type === 'checkbox') {
          if (!Array.isArray(values[field.name])) values[field.name] = [];
          if (field.checked) values[field.name].push(field.value);
          return;
        }
        if (field.type === 'radio') {
          if (field.checked) values[field.name] = field.value;
          return;
        }
        values[field.name] = field.value;
      });
      return {
        values,
        checks: [...root.querySelectorAll('[data-post-check]')].map((button, index) => ({ index, active: button.classList.contains('is-active') })),
        step: Number(root.dataset.currentStep || 1) || 1
      };
    };

    // Na edição, nada é guardado antes de o anúncio carregar: apagaria o rascunho.
    let draftReady = !editMode;
    const scheduleSave = () => { if (draftReady && !publishCompleted) store.schedule(serialize, 180); };

    const save = () => {
      if (publishCompleted || !draftReady) return null;
      try { return store.write(serialize()); } catch (_) { return null; }
    };

    const syncAvailabilityRow = (checkbox) => {
      const row = checkbox?.closest('[data-availability-row]');
      if (!row) return;
      row.classList.toggle('is-active', checkbox.checked);
      row.querySelectorAll('[data-availability-time]').forEach((input) => {
        input.disabled = !checkbox.checked;
      });
    };

    const syncPriceMode = () => {
      const priceType = form.elements.namedItem('priceType')?.value || 'A partir de';
      const quoteOnly = priceType === 'Sob orçamento';
      const price = form.elements.namedItem('initialPrice');
      const billing = form.elements.namedItem('billingUnit');
      if (price) {
        price.disabled = quoteOnly;
        price.required = !quoteOnly;
        if (quoteOnly) price.value = '';
      }
      if (billing) {
        billing.disabled = quoteOnly;
        billing.required = !quoteOnly;
        if (quoteOnly) billing.value = '';
      }
      root.querySelectorAll('[data-price-dependent]').forEach((field) => {
        field.classList.toggle('is-disabled', quoteOnly);
      });
      root.dataset.priceMode = quoteOnly ? 'quote' : 'priced';
    };

    // Um horário vale para todos os dias, salvo com "Horários diferentes por dia".
    const customHours = () => root.querySelector('[data-availability-custom]');
    const templateHours = () => [
      root.querySelector('[data-availability-template-start]'),
      root.querySelector('[data-availability-template-end]')
    ];
    const rowTimes = (checkbox) => [...(checkbox.closest('[data-availability-row]')?.querySelectorAll('[data-availability-time]') || [])];

    const syncAvailabilityHours = () => {
      if (customHours()?.checked) return;
      const [start, end] = templateHours().map((input) => input?.value || '');
      root.querySelectorAll('[data-availability-day]').forEach((checkbox) => {
        const times = rowTimes(checkbox);
        if (times[0]) times[0].value = start;
        if (times[1]) times[1].value = end;
      });
    };

    // Ao reabrir um anúncio ou rascunho, mostra por dia só se os horários forem diferentes.
    const readAvailabilityHours = () => {
      const hours = [...root.querySelectorAll('[data-availability-day]:checked')].map((checkbox) => rowTimes(checkbox).map((input) => input.value));
      if (!hours.length) return syncAvailabilityHours();
      const differs = hours.some((pair) => pair.join() !== hours[0].join());
      if (customHours()) customHours().checked = differs;
      if (!differs) templateHours().forEach((input, index) => { if (input) input.value = hours[0][index] || ''; });
      syncAvailabilityHours();
    };

    const markWeekdays = () => {
      const weekdays = new Set(['monday', 'tuesday', 'wednesday', 'thursday', 'friday']);
      root.querySelectorAll('[data-availability-day]').forEach((checkbox) => {
        if (!weekdays.has(checkbox.value)) return;
        checkbox.checked = true;
        syncAvailabilityRow(checkbox);
        checkbox.dispatchEvent(new Event('change', { bubbles: true }));
      });
    };

    // Anúncio novo começa com o que o profissional já informou no perfil.
    const prefillFromProfile = async () => {
      const repository = Doke.repositories?.professionalProfiles;
      const userId = Doke.session?.getCurrentUser?.()?.id;
      const saved = (await Doke.services?.postalCode?.loadSavedAddress?.()) || {};
      const savedRegion = [saved.city, saved.state].filter(Boolean).join(', ');
      if (!userId || typeof repository?.getByUserId !== 'function') return;
      Promise.resolve(repository.getByUserId(userId)).then((record) => {
        const fields = record?.payload || {};
        const values = {
          category: fields.mainCategory,
          specialty: String(fields.specialties || '').split(',')[0].trim().slice(0, 60),
          serviceRegion: String(fields.serviceRegion || savedRegion).trim().slice(0, 80),
          serviceCep: saved.postalCode
        };
        Object.entries(values).forEach(([name, value]) => {
          const field = form.elements.namedItem(name);
          if (!value || !field || field.value) return;
          if (field.options && ![...field.options].some((option) => option.value === value)) return;
          setNamedValue(name, value);
        });
      }).catch(() => {});
    };

    const showRestoredNotice = () => {
      if (form.querySelector('[data-draft-restored]')) return;
      const notice = document.createElement('p');
      notice.className = 'doke-system-dialog__message';
      notice.dataset.draftRestored = '';
      notice.setAttribute('role', 'status');
      notice.textContent = 'Recuperamos o que você ainda não tinha enviado. Fotos precisam ser escolhidas de novo. ';
      const discard = document.createElement('button');
      discard.type = 'button';
      discard.className = 'doke-btn doke-btn--ghost doke-btn--sm';
      discard.textContent = 'Descartar';
      discard.addEventListener('click', () => {
        publishCompleted = true;
        store.cancel();
        store.clear();
        window.location.reload();
      });
      notice.appendChild(discard);
      form.prepend(notice);
    };

    // O CEP dá a cidade e o bairro que os filtros da busca usam; o número do CEP não é publicado.
    const placeFields = () => ['serviceNeighborhood', 'serviceCity', 'serviceState'].map((name) => form.elements.namedItem(name));
    const placeHint = root.querySelector('[data-service-place]');
    const placeHintDefault = placeHint?.textContent || '';
    const placeText = () => {
      const [neighborhood, city, state] = placeFields().map((field) => field?.value || '');
      return city ? `${[neighborhood, city].filter(Boolean).join(', ')} - ${state}` : '';
    };
    const showPlace = (problem = '') => {
      const cep = form.elements.namedItem('serviceCep');
      if (!cep) return;
      const online = form.elements.namedItem('serviceMode')?.value === 'Online';
      cep.required = !online && !placeText();
      cep.setCustomValidity(problem);
      if (placeHint) placeHint.textContent = problem || placeText() || placeHintDefault;
    };
    const setPlace = (address) => {
      const before = placeText();
      const [neighborhood, city, state] = placeFields();
      neighborhood.value = address?.neighborhood || '';
      city.value = address?.city || '';
      state.value = address?.state || '';
      const region = form.elements.namedItem('serviceRegion');
      // Só preenche a região se estiver vazia ou ainda for a que veio do CEP anterior.
      if (region && placeText() && (!region.value.trim() || region.value === before)) setNamedValue('serviceRegion', placeText().slice(0, 80));
    };
    const lookupPlace = async () => {
      const field = form.elements.namedItem('serviceCep');
      const digits = field.value.replace(/\D/g, '').slice(0, 8);
      field.value = digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
      if (!digits) return showPlace();
      if (digits.length < 8) return showPlace('Digite os 8 números do CEP.');
      try {
        const address = await Doke.services.postalCode.lookup(digits);
        if (field.value.replace(/\D/g, '') !== digits) return undefined;
        setPlace(address);
        showPlace();
        scheduleSave();
      } catch (error) {
        if (field.value.replace(/\D/g, '') === digits) showPlace(window.KontratErrorText(error, 'Não foi possível consultar o CEP.'));
      }
      return undefined;
    };
    form.elements.namedItem('serviceCep')?.addEventListener('input', lookupPlace);
    form.elements.namedItem('serviceMode')?.addEventListener('change', () => showPlace());

    const restore = (draft = store.read()) => {
      if (!draft) return null;
      Object.entries(draft.values || {}).forEach(([name, value]) => {
        const fields = [...form.querySelectorAll(`[name="${CSS.escape(name)}"]`)];
        if (!fields.length) return;
        fields.forEach((field) => {
          if (field.type === 'file') return;
          if (field.type === 'checkbox') {
            field.checked = Array.isArray(value) && value.includes(field.value);
            syncAvailabilityRow(field);
          } else if (field.type === 'radio') {
            field.checked = String(value) === String(field.value);
          } else {
            field.value = value;
          }
          field.dispatchEvent(new Event('input', { bubbles: true }));
          field.dispatchEvent(new Event('change', { bubbles: true }));
        });
      });
      (draft.checks || []).forEach((entry) => {
        const button = [...root.querySelectorAll('[data-post-check]')][entry.index];
        if (!button) return;
        button.classList.toggle('is-active', Boolean(entry.active));
        button.setAttribute('aria-pressed', entry.active ? 'true' : 'false');
      });
      return draft;
    };

    const collectAvailability = () => [...form.querySelectorAll('[data-availability-day]:checked')].map((checkbox) => {
      const day = checkbox.value;
      const start = form.elements.namedItem(`availabilityStart_${day}`)?.value || '';
      const end = form.elements.namedItem(`availabilityEnd_${day}`)?.value || '';
      return { day, label: DAY_LABELS[day] || day, start, end };
    });

    const createPayload = () => {
      const data = new FormData(form);
      const currentUser = Doke.session?.getCurrentUser?.() || null;
      const selectedChecks = [...root.querySelectorAll('[data-post-check].is-active[data-value]')]
        .map((button) => button.dataset.value)
        .filter(Boolean);
      const availabilitySchedule = collectAvailability();
      return {
        id: editMode ? editId : `service_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        title: core.normalize(data.get('adTitle')),
        category: core.normalize(data.get('category')),
        specialty: core.normalize(data.get('specialty')),
        description: core.normalize(data.get('fullDescription')),
        shortDescription: core.normalize(data.get('shortDescription')),
        priceType: core.normalize(data.get('priceType')),
        priceLabel: core.normalize(data.get('priceType')) === 'Sob orçamento' ? '' : core.normalize(data.get('initialPrice')),
        billingUnit: core.normalize(data.get('priceType')) === 'Sob orçamento' ? '' : core.normalize(data.get('billingUnit')),
        state: core.normalize(data.get('serviceState')),
        city: core.normalize(data.get('serviceCity')),
        neighborhood: core.normalize(data.get('serviceNeighborhood')),
        location: core.normalize(data.get('serviceRegion')),
        serviceRegion: core.normalize(data.get('serviceRegion')),
        serviceMode: core.normalize(data.get('serviceMode')),
        availabilitySchedule,
        availability: availabilitySchedule.map((item) => `${item.label} ${item.start}–${item.end}`).join('; '),
        includedItems: core.normalize(data.get('includedItems')),
        excludedItems: core.normalize(data.get('excludedItems')),
        tags: selectedChecks,
        // É o que os filtros da busca leem.
        guaranteed: selectedChecks.includes('Garantia do serviço'),
        emergency: selectedChecks.includes('Atende emergência'),
        online: core.normalize(data.get('serviceMode')).includes('nline'),
        quoteMode: ['default', 'custom', 'disabled'].includes(core.normalize(data.get('quoteMode')).toLowerCase())
          ? core.normalize(data.get('quoteMode')).toLowerCase()
          : 'default',
        quoteTemplate: (() => {
          try {
            const parsed = JSON.parse(String(data.get('quoteTemplateJson') || '{}'));
            const questions = Array.isArray(parsed.questions) ? parsed.questions.slice(0, 10) : [];
            const source = ['default', 'custom', 'preset', 'preset_customized', 'personal_template', 'personal_template_customized', 'preset_ai_customized', 'personal_template_ai_customized', 'custom_ai_optimized'].includes(String(parsed.source || '').toLowerCase())
              ? String(parsed.source).toLowerCase()
              : (questions.length ? 'custom' : 'default');
            return {
              version: parsed.version || 1,
              status: questions.length ? 'active' : 'default',
              source,
              templateKind: ['doke', 'personal'].includes(core.normalize(parsed.templateKind).toLowerCase()) ? core.normalize(parsed.templateKind).toLowerCase() : null,
              templateId: core.normalize(parsed.templateId) || null,
              personalTemplateId: core.normalize(parsed.personalTemplateId) || null,
              templateLabel: core.normalize(parsed.templateLabel) || null,
              templateCategory: core.normalize(parsed.templateCategory) || null,
              aiOptimizationRunId: core.normalize(parsed.aiOptimizationRunId) || null,
              questions
            };
          } catch (_) {
            return { version: 1, status: 'default', source: 'default', templateKind: null, templateId: null, personalTemplateId: null, templateLabel: null, templateCategory: null, aiOptimizationRunId: null, questions: [] };
          }
        })(),
        quoteQuestions: (() => {
          try { return (JSON.parse(String(data.get('quoteTemplateJson') || '{}')).questions || []).slice(0, 10); }
          catch (_) { return []; }
        })(),
        professionalId: core.normalize(currentUser?.id || currentUser?.userId),
        providerId: core.normalize(currentUser?.id || currentUser?.userId),
        providerName: core.normalize(currentUser?.name || currentUser?.displayName) || 'Profissional Kontrat',
        status: existingService?.status || 'draft',
        moderationStatus: existingService?.approvedVersionId ? 'changes_pending_review' : 'pending_review',
        createdAt: existingService?.createdAt || new Date().toISOString()
      };
    };

    const prepareImage = (file) => {
      if (!file) return Promise.resolve('');
      if (!/^image\/(?:png|jpeg|webp|gif)$/i.test(String(file.type || ''))) return Promise.reject(new Error('Use imagens PNG, JPG, WEBP ou GIF.'));
      if (Number(file.size || 0) > 5 * 1024 * 1024) return Promise.reject(new Error('Cada imagem deve ter no máximo 5 MB.'));
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.addEventListener('load', () => resolve(String(reader.result || '')), { once: true });
        reader.addEventListener('error', () => reject(new Error('Não foi possível ler uma das imagens.')), { once: true });
        reader.readAsDataURL(file);
      });
    };

    const attachImages = async (payload) => {
      const files = [
        form.elements.namedItem('mainImage')?.files?.[0] || null,
        form.elements.namedItem('extraImageOne')?.files?.[0] || null,
        form.elements.namedItem('extraImageTwo')?.files?.[0] || null
      ];
      const prepared = await Promise.all(files.map(prepareImage));
      const images = managedExistingImages.slice(0, 3);
      prepared.forEach((url, index) => {
        if (!url) return;
        images[index] = url;
      });
      const normalized = images.filter(Boolean).slice(0, 3);
      if (!normalized.length) throw new Error('Adicione pelo menos uma imagem ao anúncio.');
      return Object.assign(payload, { image: normalized[0], images: normalized });
    };

    const persist = async (payload) => {
      const service = Doke.services?.services;
      if (typeof service?.submitForReview !== 'function') {
        throw new Error('O envio para análise não está disponível nesta versão.');
      }
      return service.submitForReview(payload, {
        editMode,
        serviceId: editMode ? editId : payload.id,
        changeClass: editMode ? 'major' : 'critical'
      });
    };

    const reset = () => {
      publishCompleted = true;
      store.clear();
      form.reset();
      existingService = null;
      managedExistingImages = [];
      existingImagesResolved = true;
      renderExistingMedia();
      root.querySelectorAll('[data-availability-day]').forEach((checkbox) => syncAvailabilityRow(checkbox));
      syncAvailabilityHours();
      root.querySelectorAll('[data-post-check]').forEach((button) => {
        const active = button.dataset.defaultActive === 'true';
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      root.querySelectorAll('[data-segment]').forEach((button) => {
        const active = button.dataset.defaultActive === 'true';
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
        if (active) {
          const input = root.querySelector(`input[name="${button.dataset.segment}"]`);
          if (input) input.value = button.dataset.value || button.textContent.trim();
        }
      });
      root.dataset.currentStep = '1';
      window.dispatchEvent(new CustomEvent('doke:service-form-reset', { detail: { root } }));
    };

    const submit = () => mutations.run('service-submit', async () => {
      save();
      setState('submitting');
      try {
        await existingLoad;
        const quoteMode = ['default', 'custom', 'disabled'].includes(String(form.elements.namedItem('quoteMode')?.value || '').toLowerCase())
          ? String(form.elements.namedItem('quoteMode').value).toLowerCase()
          : 'default';
        if (quoteMode === 'custom') window.DokeServiceQuoteTemplateBuilder?.validate?.();
        const payload = await attachImages(createPayload());
        if (!payload.title || !payload.category || !payload.shortDescription) throw new Error('Preencha título, categoria e descrição curta antes de enviar para análise.');
        if (!payload.location || !payload.serviceMode) throw new Error('Informe região e forma de atendimento.');
        if (payload.priceType !== 'Sob orçamento' && (!payload.priceLabel || !payload.billingUnit)) throw new Error('Informe o valor inicial e a unidade de cobrança.');
        if (!payload.availabilitySchedule.length) throw new Error('Selecione ao menos um dia e horário de disponibilidade.');
        const invalidTime = payload.availabilitySchedule.find((item) => !item.start || !item.end || item.start >= item.end);
        if (invalidTime) throw new Error(`Revise o horário de ${invalidTime.label}.`);
        const saved = await persist(payload);
        if (!saved?.id) throw new Error('O envio para análise não foi confirmado pela fonte de dados.');
        reset();
        core.invalidate({ domains: ['marketplace', 'profiles'], reason: editMode ? 'service-review-resubmitted' : 'service-review-submitted' });
        window.dispatchEvent(new CustomEvent('doke:service-review-submitted', { detail: { service: saved, editMode } }));
        setState('success');
        return saved;
      } catch (error) {
        publishCompleted = false;
        save();
        setState(navigator.onLine ? 'error' : 'offline', { error });
        throw error;
      }
    });

    const setNamedValue = (name, value) => {
      const fields = [...form.querySelectorAll(`[name="${CSS.escape(name)}"]`)];
      fields.forEach((field) => {
        if (field.type === 'radio') field.checked = String(field.value) === String(value);
        else if (field.type !== 'file') field.value = value == null ? '' : String(value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
      });
    };

    const populateExisting = (service) => {
      existingService = service;
      if (!service) throw new Error('Anúncio não encontrado.');
      const user = Doke.session?.getCurrentUser?.() || {};
      const ownerId = String(service.ownerId || service.professionalId || service.providerId || '');
      if (!user.id || ownerId !== String(user.id)) throw new Error('Você não pode editar este anúncio.');
      setNamedValue('adTitle', service.title);
      setNamedValue('category', service.category);
      setNamedValue('specialty', service.specialty);
      setNamedValue('shortDescription', service.shortDescription);
      setNamedValue('fullDescription', service.description);
      setNamedValue('priceType', service.priceType || (service.priceLabel ? 'A partir de' : 'Sob orçamento'));
      setNamedValue('initialPrice', window.KontratServicePrice.field(service));
      setNamedValue('billingUnit', service.billingUnit || '');
      setNamedValue('serviceRegion', service.serviceRegion || service.location || '');
      setNamedValue('serviceMode', service.serviceMode || '');
      setNamedValue('serviceState', service.state || '');
      setNamedValue('serviceCity', service.city || '');
      setNamedValue('serviceNeighborhood', service.neighborhood || '');
      showPlace();
      setNamedValue('includedItems', service.includedItems || '');
      setNamedValue('excludedItems', service.excludedItems || '');
      const quoteTemplate = service.quoteTemplate || { version: service.quoteTemplateVersion || 1, questions: service.quoteQuestions || [] };
      const quoteMode = ['default', 'custom', 'disabled'].includes(String(service.quoteMode || '').toLowerCase())
        ? String(service.quoteMode).toLowerCase()
        : (Array.isArray(quoteTemplate.questions) && quoteTemplate.questions.length ? 'custom' : 'default');
      setNamedValue('quoteMode', quoteMode);
      setNamedValue('quoteTemplateJson', JSON.stringify(quoteTemplate));
      window.DokeServiceQuoteTemplateBuilder?.load?.(quoteTemplate);
      const selectedTags = new Set(Array.isArray(service.tags) ? service.tags : []);
      root.querySelectorAll('[data-post-check][data-value]').forEach((button) => {
        const active = selectedTags.has(button.dataset.value);
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      const availability = Array.isArray(service.availabilitySchedule) ? service.availabilitySchedule : [];
      root.querySelectorAll('[data-availability-day]').forEach((checkbox) => {
        const entry = availability.find((item) => item.day === checkbox.value);
        checkbox.checked = Boolean(entry);
        const row = checkbox.closest('[data-availability-row]');
        const times = row ? [...row.querySelectorAll('[data-availability-time]')] : [];
        if (entry && times[0]) times[0].value = entry.start || '';
        if (entry && times[1]) times[1].value = entry.end || '';
        syncAvailabilityRow(checkbox);
      });
      readAvailabilityHours();
      managedExistingImages = Array.isArray(service.images)
        ? service.images.filter(Boolean).slice(0, 3)
        : (service.image ? [service.image] : []);
      existingImagesResolved = true;
      renderExistingMedia();
      syncPriceMode();
      window.dispatchEvent(new CustomEvent('doke:service-edit-loaded', { detail: { service, hasExistingImages: Boolean(managedExistingImages.length), images: managedExistingImages.slice() } }));
      return service;
    };

    if (editMode) {
      existingLoad = Promise.resolve().then(() => {
        const services = Doke.services?.services;
        if (typeof services?.getOwnedReviewDraft === 'function') {
          return services.getOwnedReviewDraft(editId).then((draft) => draft || services.getById?.(editId));
        }
        return services?.getById?.(editId);
      }).then((service) => {
        // Lido antes de preencher: o preenchimento dispara os eventos de digitação.
        const pending = store.read();
        populateExisting(service);
        const published = JSON.stringify(serialize().values);
        if (pending && JSON.stringify(pending.values) !== published) {
          restore(pending);
          showPlace();
          try { window.DokeServiceQuoteTemplateBuilder?.load?.(JSON.parse(pending.values.quoteTemplateJson)); } catch (_) {}
          readAvailabilityHours();
          syncPriceMode();
          showRestoredNotice();
        }
        draftReady = true;
        return service;
      }).catch((error) => {
        existingImagesResolved = true;
        renderExistingMedia();
        setState('error', { error });
        window.dispatchEvent(new CustomEvent('doke:service-edit-error', { detail: { error } }));
        throw error;
      });
    }

    form.addEventListener('input', () => scheduleSave());
    form.addEventListener('change', (event) => {
      if (event.target.matches('[data-availability-day]')) syncAvailabilityRow(event.target);
      if (event.target.matches('[data-availability-day], [data-availability-custom], [data-availability-template-start], [data-availability-template-end]')) syncAvailabilityHours();
      if (event.target.matches('[name="priceType"]')) syncPriceMode();
      scheduleSave();
    });
    root.addEventListener('click', (event) => {
      const primaryButton = event.target.closest('[data-existing-media-primary]');
      if (primaryButton) {
        const index = Number(primaryButton.dataset.existingMediaPrimary);
        if (Number.isInteger(index) && index > 0 && managedExistingImages[index]) {
          const selected = managedExistingImages.splice(index, 1)[0];
          managedExistingImages.unshift(selected);
          renderExistingMedia();
        }
        return;
      }
      const removeButton = event.target.closest('[data-existing-media-remove]');
      if (removeButton) {
        const index = Number(removeButton.dataset.existingMediaRemove);
        if (Number.isInteger(index) && managedExistingImages[index]) {
          managedExistingImages.splice(index, 1);
          renderExistingMedia();
        }
        return;
      }
      if (event.target.closest('[data-availability-apply]')) markWeekdays();
      if (event.target.closest('[data-post-check], [data-segment], [data-step-target], [data-step-next], [data-step-back]')) scheduleSave();
      if (event.target.closest('[data-segment="priceType"]')) window.setTimeout(syncPriceMode, 0);
    });
    window.addEventListener('beforeunload', save);

    root.querySelectorAll('[data-availability-day]').forEach((checkbox) => syncAvailabilityRow(checkbox));
    const draft = editMode ? null : restore();
    showPlace();
    if (draft && Object.values(draft.values || {}).some((value) => String(value).trim())) showRestoredNotice();
    if (!editMode) {
      readAvailabilityHours();
      prefillFromProfile();
    }
    syncPriceMode();
    renderExistingMedia();
    setState('ready');
    const api = Object.freeze({
      submit,
      saveDraft: save,
      clearDraft: store.clear,
      reset,
      getDraft: serialize,
      getAvailability: collectAvailability,
      getManagedImages: () => managedExistingImages.slice(),
      restoredStep: Number(draft?.step || 1) || 1,
      editMode,
      editId,
      ready: existingLoad
    });
    instances.set(root, api);
    Doke.serviceFormExperience = api;
    return api;
  };

  window.DokeInitServiceForm = initServiceForm;
})();
