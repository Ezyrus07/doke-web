(() => {
  'use strict';

  const initBecomePro = async () => {
    const root = document.querySelector('[data-become-pro-page]');
    if (!root || root.dataset.ready === 'true') return;
    root.dataset.ready = 'true';

    const hydration = window.DokePageHydration?.create?.({
      page: 'tornar-profissional',
      root,
      pendingSelectors: '[data-professional-onboarding-hydration-pending]',
      readySelectors: '[data-professional-onboarding-hydration-ready]',
      errorSelectors: '[data-state-error]',
      skeletonMode: 'never',
      maxDuration: 8000,
      hasItems: () => true
    }) || null;
    hydration?.start();

    window.DokeHomeDrawer?.create?.()();

    const form = root.querySelector('.become-pro-form');
    const formLayout = root.querySelector('[data-professional-profile-form-layout]');
    const statusCard = root.querySelector('[data-professional-profile-status]');
    const statusBadge = root.querySelector('[data-professional-profile-status-badge]');
    const statusTitle = root.querySelector('[data-professional-profile-status-title]');
    const statusDescription = root.querySelector('[data-professional-profile-status-description]');
    const statusDate = root.querySelector('[data-professional-profile-status-date]');
    const verificationLink = root.querySelector('[data-professional-verification-link]');
    const feedback = root.querySelector('[data-professional-profile-feedback]');
    const nextButton = root.querySelector('[data-step-next]');
    const exitButton = root.querySelector('[data-step-exit]');
    const submitState = root.querySelector('[data-submit-state]');
    const submitCloseButtons = [...root.querySelectorAll('[data-submit-close]')];
    const submitPrimaryAction = root.querySelector('[data-submit-verification]');
    const counterSource = root.querySelector('[data-count-source]');
    const counterValue = root.querySelector('[data-count-value]');
    const categorySelect = form?.elements?.namedItem('mainCategory') || null;
    const otherCategoryInput = form?.elements?.namedItem('otherCategory') || null;
    const otherCategoryField = root.querySelector('[data-other-category-field]');
    const experience = window.Doke?.professionalOnboardingExperience;
    const navigationRegistry = window.DokeNavigationRegistry;

    let submitting = false;
    let currentProfile = null;
    let saveTimer = 0;

    const currentUser = () => {
      try {
        return window.Doke?.session?.getCurrentUser?.() || window.DokeAuth?.service?.getCurrentUser?.() || null;
      } catch (error) {
        return null;
      }
    };

    const resolveProfileDestination = (profile) => {
      if (!navigationRegistry?.resolveProfileDestination) {
        const role = String(currentUser()?.role || currentUser()?.type || '').toLowerCase();
        return {
          state: role === 'professional' ? 'professional_active' : 'personal_profile',
          href: role === 'professional' ? 'perfil-profissional.html' : 'tornar-profissional.html',
          label: role === 'professional' ? 'Gerenciar perfil' : 'Continuar perfil'
        };
      }
      return navigationRegistry.resolveProfileDestination({
        user: currentUser(),
        professionalProfile: profile || null
      });
    };

    const navigateToDestination = async (destination) => {
      const redirectStates = ['professional_active', 'verification_pending', 'verification_rejected'];
      if (!destination?.href || redirectStates.indexOf(destination.state) === -1) return false;
      const navigate = window.Doke?.navigation?.go || window.DokeNavigate;
      if (typeof navigate === 'function') {
        await navigate(destination.href, {
          replace: true,
          source: `tornar-profissional-${destination.state || 'redirect'}`
        });
      } else {
        window.location.replace(destination.href);
      }
      return true;
    };

    const showFeedback = (message, error = false) => {
      if (!feedback) return;
      feedback.textContent = message || '';
      feedback.hidden = !message;
      feedback.classList.toggle('is-error', Boolean(error));
      feedback.classList.toggle('is-success', Boolean(message) && !error);
    };

    const clearFeedback = () => showFeedback('');

    const focusField = (fieldName) => {
      if (!fieldName || !form) return;
      const control = form.querySelector(`[name="${CSS.escape(fieldName)}"], [data-profile-setup-field="${CSS.escape(fieldName)}"]`);
      control?.focus?.({ preventScroll: true });
      control?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    };

    const handleError = (error) => {
      showFeedback(window.KontratErrorText(error, 'Não foi possível concluir esta ação.'), true);
      focusField(error?.field);
    };

    const updateCount = () => {
      if (counterValue && counterSource) counterValue.textContent = String(counterSource.value.length);
    };

    const isOtherCategory = () => String(categorySelect?.value || '') === 'Outros';

    const syncOtherCategoryField = () => {
      const active = isOtherCategory();
      if (otherCategoryField) otherCategoryField.hidden = !active;
      if (otherCategoryInput) {
        otherCategoryInput.disabled = !active;
        otherCategoryInput.required = active;
        otherCategoryInput.setAttribute('aria-required', active ? 'true' : 'false');
      }
    };

    const fieldValue = (name) => String(form?.elements?.namedItem(name)?.value || '').trim();

    const persistDraft = async () => {
      if (!experience?.save || !form || (currentProfile?.status && currentProfile.status !== 'draft')) return null;
      try {
        currentProfile = await experience.save(form, 1) || currentProfile;
        root.dataset.professionalProfileStatus = currentProfile?.status || 'draft';
        return currentProfile;
      } catch (error) {
        if (!submitting) handleError(error);
        return null;
      }
    };

    const scheduleDraft = () => {
      window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(persistDraft, 260);
    };

    const setSubmitting = (active) => {
      submitting = active;
      if (nextButton) {
        nextButton.disabled = active;
        nextButton.setAttribute('aria-busy', active ? 'true' : 'false');
        nextButton.textContent = active
          ? 'Criando perfil…'
          : 'Criar perfil profissional';
      }
      form?.querySelectorAll('input, select, textarea, button').forEach((control) => {
        if (control === nextButton) return;
        control.disabled = active;
      });
    };

    const formatDate = (value) => {
      if (!value) return '';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '';
      return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
    };

    const renderProfile = (profile, destination = resolveProfileDestination(profile)) => {
      currentProfile = profile || null;
      const status = currentProfile?.status || 'draft';
      root.dataset.professionalProfileStatus = status;
      const isEditable = !currentProfile || status === 'draft';

      if (formLayout) formLayout.hidden = !isEditable;
      if (statusCard) statusCard.hidden = isEditable;
      if (verificationLink) {
        const verificationStatus = String(currentProfile?.verificationStatus || 'not_started').toLowerCase();
        const documentStatus = String(currentProfile?.documentStatus || 'not_started').toLowerCase();
        const verificationComplete = verificationStatus === 'verified' && documentStatus === 'verified';
        const isActiveProfessional = destination?.state === 'professional_active' || verificationComplete;
        verificationLink.hidden = isEditable;
        verificationLink.href = isActiveProfessional ? 'perfil-profissional.html' : 'verificacao-profissional.html';
        verificationLink.textContent = isActiveProfessional
          ? 'Gerenciar perfil'
          : (destination?.state === 'verification_rejected' || verificationStatus === 'rejected' || documentStatus === 'rejected'
            ? 'Corrigir e reenviar'
            : (verificationStatus === 'submitted' || verificationStatus === 'under_review' || documentStatus === 'submitted' || documentStatus === 'under_review' || destination?.state === 'verification_pending'
              ? 'Acompanhar verificação'
              : 'Iniciar verificação'));
      }
      if (isEditable) return;

      const presentation = experience?.getPresentation?.(status) || {};
      if (statusBadge) statusBadge.textContent = presentation.label || 'Perfil profissional';
      if (statusTitle) statusTitle.textContent = presentation.title || 'Perfil profissional criado';
      if (statusDescription) statusDescription.textContent = presentation.description || '';

      const formatted = formatDate(currentProfile?.completedAt || currentProfile?.updatedAt);
      if (statusDate) {
        statusDate.hidden = !formatted;
        statusDate.textContent = formatted ? `Criado em: ${formatted}` : '';
      }
    };

    nextButton?.addEventListener('click', async () => {
      if (submitting) return;

      clearFeedback();
      try {
        experience?.validateStep?.(form, 1);
        experience?.validateStep?.(form, 2);
      } catch (error) {
        handleError(error);
        return;
      }

      const preparedDraft = experience?.serialize?.(form, 2);
      setSubmitting(true);
      experience?.setState?.('submitting');

      try {
        currentProfile = await experience?.complete?.(form, 2, preparedDraft);
        experience?.setState?.('success');
        if (submitState) {
          submitState.hidden = false;
          if (submitState instanceof HTMLDialogElement && typeof submitState.showModal === 'function') {
            if (!submitState.open) submitState.showModal();
          } else {
            submitState.classList.add('is-visible');
          }
        }
        window.requestAnimationFrame(() => submitPrimaryAction?.focus({ preventScroll: true }));
      } catch (error) {
        experience?.setState?.(navigator.onLine === false ? 'offline' : 'error', { error });
        handleError(error);
      } finally {
        setSubmitting(false);
      }
    });

    const finalizeSubmitState = () => {
      if (submitState) {
        submitState.classList.remove('is-visible');
        submitState.hidden = true;
      }
      renderProfile(currentProfile);
      experience?.setState?.('ready');
      statusCard?.focus?.({ preventScroll: true });
    };

    const closeSubmitState = () => {
      if (submitState instanceof HTMLDialogElement && submitState.open) {
        submitState.close();
        return;
      }
      finalizeSubmitState();
    };

    submitCloseButtons.forEach((button) => button.addEventListener('click', closeSubmitState));
    submitState?.addEventListener('close', finalizeSubmitState);

    exitButton?.addEventListener('click', async (event) => {
      if (submitting) {
        event.preventDefault();
        return;
      }

      event.preventDefault();
      const target = exitButton.getAttribute('href') || 'meu-perfil.html';
      exitButton.setAttribute('aria-busy', 'true');
      window.clearTimeout(saveTimer);

      try {
        if (experience?.save) {
          const saved = await persistDraft();
          if (!saved) return;
        }
        const navigate = window.Doke?.navigation?.go || window.DokeNavigate;
        if (typeof navigate !== 'function') throw new Error('Kontrat navigation lifecycle is unavailable.');
        await navigate(target, { source: 'tornar-profissional-exit' });
      } finally {
        exitButton.removeAttribute('aria-busy');
      }
    });

    categorySelect?.addEventListener('change', () => {
      syncOtherCategoryField();
      if (isOtherCategory()) otherCategoryInput?.focus({ preventScroll: true });
    });
    counterSource?.addEventListener('input', updateCount);
    form?.addEventListener('input', scheduleDraft);
    form?.addEventListener('change', scheduleDraft);

    experience?.setState?.('loading');

    try {
      currentProfile = await experience?.load?.();
      const destination = resolveProfileDestination(currentProfile);
      if (await navigateToDestination(destination)) return;
      if (currentProfile?.status === 'draft') {
        experience?.hydrate?.(form, currentProfile);
        syncOtherCategoryField();
      }
      syncOtherCategoryField();
      const region = form?.elements?.namedItem('serviceRegion');
      const saved = (await window.Doke?.services?.postalCode?.loadSavedAddress?.()) || {};
      if (region && !region.value) region.value = [saved.city, saved.state].filter(Boolean).join(', ');
      updateCount();
      experience?.setState?.('ready');
      hydration?.ready({ hasItems: true });
      renderProfile(currentProfile, destination);
    } catch (error) {
      experience?.setState?.('error', { error });
      hydration?.error(error);
      handleError(error);
    }
  };

  window.DokeInitBecomePro = initBecomePro;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initBecomePro, { once: true });
  else initBecomePro();
})();
