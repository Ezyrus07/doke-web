const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

function createStorage() {
  const data = new Map();
  return {
    getItem: (key) => data.has(key) ? data.get(key) : null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    dump: () => new Map(data)
  };
}

(async () => {
  const storage = createStorage();
  const sessionStorage = createStorage();
  const events = [];
  let provider = 'mock';
  let sessionUser = { id: 'client_verification', name: 'Cliente Verificação', role: 'client', type: 'client', profile: { city: 'Salvador', state: 'BA' } };

  const window = {
    Doke: {
      repositories: {},
      services: {},
      session: {
        getCurrentUser: () => sessionUser,
        getSession: () => ({ provider, token: 'mock-token', remember: true, sessionStatus: 'active' }),
        setCurrentUser: (user) => { sessionUser = user; return { user }; }
      }
    },
    localStorage: storage,
    sessionStorage,
    dispatchEvent: (event) => events.push(event)
  };
  window.window = window;

  const context = {
    window,
    console,
    Date,
    Map,
    CustomEvent: function CustomEvent(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };

  const files = [
    'assets/js/repositories/professional-profiles-repository.js',
    'assets/js/repositories/professional-identity-verifications-repository.js',
    'assets/js/services/professional-identity-verification-service.js'
  ];
  files.forEach((file) => vm.runInNewContext(fs.readFileSync(file, 'utf8'), context, { filename: file }));

  const profileRepo = window.Doke.repositories.professionalProfiles;
  const verificationRepo = window.Doke.repositories.professionalIdentityVerifications;
  const service = window.Doke.services.professionalIdentityVerification;

  const professionalProfile = await profileRepo.completeSetup(sessionUser.id, {
    payload: {
      mainCategory: 'Pintura',
      specialties: 'Pintura residencial',
      shortBio: 'Atendimento residencial com cuidado e compromisso.',
      serviceRegion: 'Salvador',
      experienceYears: '1 a 2 anos',
      truthConfirmed: true,
      termsAccepted: true
    }
  });
  assert.strictEqual(professionalProfile.status, 'pending_verification');

  const basePayload = {
    verificationType: 'individual',
    legalName: 'Cliente Verificação da Silva',
    taxId: '12345678901',
    birthDate: '2000-01-10',
    postalCode: '40000000',
    street: 'Rua Exemplo',
    number: '10',
    complement: '',
    district: 'Centro',
    city: 'Salvador',
    state: 'BA',
    documentType: 'RG',
    documentFront: { fileName: 'frente.jpg', size: 1000, type: 'image/jpeg' },
    documentBack: { fileName: 'verso.jpg', size: 1000, type: 'image/jpeg' },
    selfieDocument: { fileName: 'selfie.jpg', size: 1000, type: 'image/jpeg' },
    proofOfAddress: { fileName: 'comprovante.pdf', size: 1000, type: 'application/pdf' },
    truthConfirmed: true,
    consentAccepted: true
  };

  assert.throws(() => service.validateStep({ ...basePayload, taxId: '123' }, 1), /CPF válido/);
  assert.throws(() => service.validateStep({ ...basePayload, birthDate: '2015-01-01' }, 1), /18 anos/);
  assert.throws(() => service.validateStep({ ...basePayload, documentFront: null }, 2), /frente do documento/);
  assert.throws(() => service.validateStep({ ...basePayload, consentAccepted: false }, 3), /Autorize/);

  const businessPayload = {
    ...basePayload,
    verificationType: 'business',
    legalName: 'Empresa Exemplo Ltda',
    taxId: '12345678000199',
    birthDate: '',
    representativeName: 'Responsável Legal',
    businessDocument: { fileName: 'contrato.pdf', size: 1200, type: 'application/pdf' }
  };
  assert.strictEqual(service.validateAll(businessPayload).verificationType, 'business');
  assert.throws(() => service.validateStep({ ...businessPayload, businessDocument: null }, 2), /documento empresarial/);

  const contextResult = await service.getContext();
  assert.strictEqual(contextResult.professionalProfile.id, professionalProfile.id);
  assert.strictEqual(contextResult.verification, null);

  const draft = await service.saveDraft({ currentStep: 2, payload: { ...basePayload, truthConfirmed: false, consentAccepted: false } });
  assert.strictEqual(draft.status, 'not_started');
  assert.strictEqual(draft.currentStep, 2);

  const sensitiveFields = ['taxId', 'street', 'birthDate', 'legalName'];
  const assertBrowserStoragePrivate = () => {
    const serialized = JSON.stringify([...storage.dump(), ...sessionStorage.dump()]);
    for (const field of sensitiveFields) {
      assert(!serialized.includes(basePayload[field]), `Browser storage must not retain ${field}.`);
    }
  };
  assert.strictEqual((await service.getCurrentVerification()).payload.taxId, basePayload.taxId,
    'O rascunho da fixture deve preservar o CPF somente no mesmo runtime.');
  assertBrowserStoragePrivate();

  const reloadWindow = {
    Doke: {
      repositories: {},
      services: {},
      session: window.Doke.session
    },
    localStorage: storage,
    sessionStorage,
    dispatchEvent: () => {}
  };
  reloadWindow.window = reloadWindow;
  const reloadContext = { window: reloadWindow, console, Date, Map, CustomEvent: context.CustomEvent };
  files.forEach((file) => vm.runInNewContext(fs.readFileSync(file, 'utf8'), reloadContext, { filename: `reload:${file}` }));
  const reloaded = await reloadWindow.Doke.services.professionalIdentityVerification.getCurrentVerification();
  assert.strictEqual(reloaded, null, 'Um novo runtime não pode recuperar o rascunho sensível da fixture.');

  const concurrentSubmissions = await Promise.allSettled([
    service.submit({ payload: basePayload }),
    service.submit({ payload: basePayload })
  ]);
  const fulfilledSubmissions = concurrentSubmissions.filter((result) => result.status === 'fulfilled');
  const rejectedSubmissions = concurrentSubmissions.filter((result) => result.status === 'rejected');
  assert.strictEqual(fulfilledSubmissions.length, 1, 'Somente um envio concorrente pode ser aceito.');
  assert.strictEqual(rejectedSubmissions.length, 1, 'O segundo envio concorrente deve ser bloqueado.');
  assert.match(String(rejectedSubmissions[0].reason && rejectedSubmissions[0].reason.message), /já foi enviada|não pode ser reenviada/);
  const submitted = fulfilledSubmissions[0].value;
  assert.strictEqual(submitted.status, 'submitted');
  assertBrowserStoragePrivate();
  const submittedPayload = (await verificationRepo.getById(submitted.id)).payload;
  for (const field of sensitiveFields) {
    assert(!JSON.stringify(submittedPayload).includes(basePayload[field]), `O registro submetido não deve reter ${field}.`);
  }
  assert.strictEqual(submittedPayload.taxIdLast4, basePayload.taxId.slice(-4));
  assert.strictEqual((await profileRepo.getByUserId('client_verification')).verificationStatus, 'submitted');
  assert.strictEqual((await verificationRepo.list({ userId: sessionUser.id })).length, 1);
  await assert.rejects(async () => service.submit({ payload: basePayload }), /já foi enviada|não pode ser reenviada/);
  await assert.rejects(async () => service.saveDraft({ currentStep: 1, payload: basePayload }), /não pode ser alterada/);

  assert.throws(() => service.startReview(submitted.id), /Somente suporte ou administração/);
  sessionUser = { id: 'admin_verification', role: 'admin', type: 'admin' };
  assert.throws(() => service.startReview(submitted.id), { code: 'DOKE_PROFESSIONAL_REVIEW_AUTHORITY_UNAVAILABLE' });

  // Simule o estado rejeitado para verificar a reabertura da fixture pelo titular.
  await verificationRepo.transition(submitted.id, 'under_review');
  const rejectionReason = 'A imagem do documento está ilegível e precisa ser reenviada.';
  await verificationRepo.transition(submitted.id, 'rejected', { reason: rejectionReason });
  await profileRepo.setVerificationStatus(professionalProfile.id, 'rejected');
  sessionUser = { id: 'client_verification', role: 'client', type: 'client' };
  const reopened = await service.reopenRejected();
  assert.strictEqual(reopened.status, 'not_started');
  assert.strictEqual((await profileRepo.getByUserId(sessionUser.id)).verificationStatus, 'not_started');
  const resubmitted = await service.submit({ payload: basePayload });
  assert.strictEqual(resubmitted.status, 'submitted');

  const reviewCalls = [];
  const draftCalls = [];
  let approvalRole = 'client';
  window.DokeSupabase = {
    getClient: () => ({
      functions: {
        async invoke(name, { body }) {
          assert.strictEqual(name, 'professional-verification-operations');
          assert.strictEqual(body.verificationId, resubmitted.id);
          reviewCalls.push(body);
          if (body.action === 'start') return { data: { id: resubmitted.id } };
          if (body.action === 'detail') return { data: { item: { id: resubmitted.id, status: 'under_review' } } };
          if (body.decision === 'reject') return { data: { status: 'rejected', role: 'client' } };
          assert.strictEqual(body.decision, 'approve');
          return { data: { status: 'verified', role: approvalRole } };
        }
      }
    }),
    async invokeSelfService(operation, args) {
      assert.strictEqual(operation, 'save_professional_verification_draft');
      draftCalls.push(args);
      return { status: 'not_started', currentStep: args.p_current_step, payload: args.p_payload };
    }
  };
  provider = 'supabase';
  const remoteDraft = await service.saveDraft({ currentStep: 2, payload: basePayload });
  assert.strictEqual(remoteDraft.currentStep, 2);
  assert.strictEqual(draftCalls[0].p_payload.verificationType, 'individual');
  for (const field of ['taxId', 'documentFront', 'documentBack', 'selfieDocument', 'proofOfAddress', 'businessDocument']) {
    assert(!Object.hasOwn(draftCalls[0].p_payload, field), `O rascunho remoto não deve enviar ${field}.`);
  }
  assertBrowserStoragePrivate();
  assert.throws(() => service.approve(resubmitted.id), /Somente suporte ou administração/);
  assert.strictEqual(reviewCalls.length, 0, 'Uma conta cliente não deve acionar o gateway de análise.');

  sessionUser = { id: 'admin_verification', role: 'admin', type: 'admin' };
  assert.strictEqual((await service.startReview(resubmitted.id)).status, 'under_review');
  const rejected = await service.reject(resubmitted.id, rejectionReason);
  assert.strictEqual(rejected.status, 'rejected');
  assert.strictEqual(rejected.rejectionReason, rejectionReason);
  assert.strictEqual(reviewCalls[2].rejectionReason, rejectionReason);
  await assert.rejects(service.approve(resubmitted.id), { code: 'DOKE_PROFESSIONAL_ROLE_RECONCILIATION_INCOMPLETE' });
  approvalRole = 'professional';
  const verified = await service.approve(resubmitted.id);
  assert.strictEqual(verified.status, 'verified');
  assert.strictEqual(verified.role, 'professional');
  assert.strictEqual(verified.id, resubmitted.id);
  provider = 'mock';
  assert.strictEqual((await profileRepo.getByUserId('client_verification')).status, 'pending_verification',
    'A aprovação remota não pode promover um perfil de fixture no navegador.');
  await verificationRepo.transition(resubmitted.id, 'under_review');
  await verificationRepo.transition(resubmitted.id, 'verified');
  await assert.rejects(verificationRepo.transition(resubmitted.id, 'rejected'), /Transição inválida/);
  assert(events.some(({ type, detail }) => type === 'doke:professional-verification-approved' && detail.verification.id === verified.id));

  const html = fs.readFileSync('verificacao-profissional.html', 'utf8');
  const page = fs.readFileSync('assets/js/pages/verificacao-profissional.js', 'utf8');
  const verificationService = fs.readFileSync('assets/js/services/professional-identity-verification-service.js', 'utf8');
  const setupHtml = fs.readFileSync('tornar-profissional.html', 'utf8');
  const ownerProfileHtml = fs.readFileSync('meu-perfil.html', 'utf8');
  const ownerProfilePage = fs.readFileSync('assets/js/pages/owner-profile-experience.js', 'utf8');
  const flowContract = fs.readFileSync('assets/css/pages/flow-page-contract.css', 'utf8');
  const router = fs.readFileSync('assets/js/core/stable-shell-router.js', 'utf8');
  const hydration = fs.readFileSync('assets/js/core/page-hydration.js', 'utf8');

  assert(html.includes('Verificação de identidade'));
  assert(html.includes('name="taxId"'));
  assert(html.includes('name="documentFront"'));
  assert(html.includes('name="selfieDocument"'));
  assert(html.includes('name="businessDocument"'));
  assert(html.includes('Enviar para análise') || page.includes('Enviar para análise'));
  assert(page.includes('var submissionPayload = serialize();'), 'O payload final deve ser capturado antes de desabilitar os campos.');
  assert(page.indexOf('var submissionPayload = serialize();') < page.indexOf('setSubmitting(true);'), 'A serialização precisa ocorrer antes do estado de envio.');
  const verificationCss = fs.readFileSync('assets/css/pages/verificacao-profissional.css', 'utf8');
  assert(verificationCss.includes('.professional-verification-actions'));
  assert(verificationCss.includes('.professional-verification-layout[hidden]'), 'O layout do formulário precisa respeitar hidden mesmo com display grid compartilhado.');
  assert(verificationCss.includes('[data-professional-verification-resume][hidden]'), 'O botão de correção precisa permanecer oculto fora do estado rejected.');
  assert(verificationCss.includes('margin-top: 30px'));
  assert((html.match(/data-verification-secondary/g) || []).length === 1, 'A barra deve ter um único controle secundário.');
  assert(!html.includes('data-verification-back'), 'Não deve existir um terceiro botão de retorno.');
  assert(!html.includes('data-verification-exit'), 'Salvar e sair e Voltar devem compartilhar o mesmo controle.');
  assert(html.includes('data-professional-verification-loading'), 'O loading canônico de submissão deve existir.');
  assert(html.includes('doke-loading-spinner doke-loading-spinner--lg'), 'O loading deve reutilizar o spinner canônico do orçamento.');
  assert(html.includes('doke-system-dialog__surface'), 'O sucesso deve usar a janela do sistema.');
  assert(!page.includes('var minimumLoading'), 'O envio não deve impor duração mínima artificial ao feedback.');
  assert(page.includes('currentVerification = await service.submit({ payload: submissionPayload });'), 'O feedback deve durar exatamente a operação real de envio.');
  assert(html.includes('class="professional-verification-content" data-professional-verification-hydration-ready'), 'A hidratação deve revelar um wrapper neutro, não o formulário diretamente.');
  assert(!html.includes('data-professional-verification-form-layout data-professional-verification-hydration-ready'), 'O formulário não pode ser reaberto automaticamente pela hidratação.');
  assert(page.includes('formLayout.hidden = !editable'), 'A projeção do status deve controlar a visibilidade do formulário.');
  assert(page.includes("var canCorrect = status === 'rejected'"), 'Corrigir e reenviar deve existir somente após rejeição.');
  assert(page.lastIndexOf('renderStatus(currentVerification);') < page.indexOf('hydration && hydration.ready({ hasItems: true });'), 'A projeção de status deve ocorrer antes da liberação da hidratação para evitar flash de estado incorreto.');
  assert(verificationService.includes('PROFESSIONAL_IDENTITY_VERIFICATION_SUBMISSION_LOCKED'), 'O service deve bloquear reenvio após submissão.');
  const verificationRepository = fs.readFileSync('assets/js/repositories/professional-identity-verifications-repository.js', 'utf8');
  assert(verificationRepository.includes('PROFESSIONAL_IDENTITY_VERIFICATION_SUBMISSION_LOCKED'), 'O repository deve bloquear reenvio após submissão.');
  assert(setupHtml.includes('verificacao-profissional.html'));
  assert(ownerProfileHtml.includes('data-professional-next-step'));
  assert(ownerProfileHtml.includes('verificacao-profissional.html'));
  assert(ownerProfilePage.includes('loadProfessionalNextStep'));
  assert(ownerProfilePage.includes('Acompanhar verificação'));
  assert(flowContract.includes('[data-page="verificacao-profissional"]'));
  assert(flowContract.includes('.professional-verification-intro h1'));
  assert(router.includes("'/verificacao-profissional.html': ['DokeInitProfessionalVerification']"));
  assert(hydration.includes("'/verificacao-profissional.html'"));
  assert(!page.includes('localStorage'));
  assert(!verificationService.includes('localStorage'));

  const migration = fs.readFileSync('supabase/migrations/008_professional_identity_verification.sql', 'utf8');
  assert(migration.includes('professional_identity_verifications'));
  assert(migration.includes("status in ('not_started', 'submitted', 'under_review', 'verified', 'rejected')"));
  assert(migration.includes('tax_id_digest'));
  assert(migration.includes('tax_id_last4'));
  assert(!/tax_id\s+text/.test(migration), 'Migration must not persist raw tax identifiers.');

  console.log(JSON.stringify({
    professionalIdentityVerification: true,
    fixtureDraftAvailableInCurrentRuntime: true,
    sensitiveFixtureDraftMemoryOnly: true,
    remoteDraftSanitized: true,
    individualAndBusinessValidation: true,
    documentValidation: true,
    duplicateSubmissionBlocked: true,
    reviewPermissions: true,
    rejectionCorrection: true,
    professionalApprovalRequiresCanonicalConfirmation: true,
    terminalFixtureApproval: true,
    routeAndHydrationRegistered: true,
    eventsPublished: events.some((event) => event.type === 'doke:professional-verification-submitted')
  }));
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
