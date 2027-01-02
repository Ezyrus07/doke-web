#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = process.cwd();
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const failures = [];
const check = (condition, message) => {
  try { assert.ok(condition, message); }
  catch (error) { failures.push(error.message); }
};

const announceHtml = read('anunciar-servico.html');
const announceCss = read('assets/css/pages/anunciar-servico.css');
const announcePage = read('assets/js/pages/anunciar-servico.js');
const accessService = read('assets/js/services/professional-access-service.js');
const verificationHtml = read('verificacao-profissional.html');
const verificationPage = read('assets/js/pages/verificacao-profissional.js');
const hydrationCore = read('assets/js/core/page-hydration.js');
const stableRouter = read('assets/js/core/stable-shell-router.js');

const scriptIndex = (html, fragment) => html.indexOf(fragment);

check(/data-state-boundary=["']anunciar-servico["'][^>]*data-view-state=["']loading["'][^>]*aria-busy=["']true["']/i.test(announceHtml),
  'anunciar-servico deve iniciar com boundary loading e aria-busy=true.');
check(/data-post-service-guard-hydration-skeleton/i.test(announceHtml),
  'anunciar-servico deve possuir skeleton estrutural próprio do guard.');
check(/data-post-service-guard-ready[^>]*hidden/i.test(announceHtml),
  'conteúdo protegido de anunciar-servico deve iniciar oculto.');
check(/data-post-service-guard-error[^>]*hidden/i.test(announceHtml),
  'anunciar-servico deve possuir erro recuperável inicialmente oculto.');
check(/data-post-service-guard-retry[^>]*data-page-hydration-retry/i.test(announceHtml),
  'retry do guard deve ser reconhecido pelo lifecycle compartilhado.');
check(scriptIndex(announceHtml, 'assets/js/core/page-hydration.js') > -1
  && scriptIndex(announceHtml, 'assets/js/core/page-hydration.js') < scriptIndex(announceHtml, 'assets/js/core/stable-shell-router.js'),
  'page-hydration deve carregar antes do stable-shell-router em anunciar-servico.');
check(/html:not\(\[data-professional-access-state="allowed"\]\)\s+body:is\([^)]+\)\s+\[data-post-service-guard-ready\]\s*\{[^}]+visibility:\s*hidden/.test(announceCss),
  'CSS deve ocultar especificamente o conteúdo protegido até a autorização.');
check(/DokePageHydration\?\.create|DokePageHydration\.create/.test(announcePage),
  'anunciar-servico deve delegar skeleton/ready/error ao page-hydration compartilhado.');
check(/pendingSelectors:\s*['"]\[data-post-service-guard-hydration-skeleton\]['"]/.test(announcePage)
  && /skeletonMode:\s*['"]never['"]/.test(announcePage),
  'guard de anunciar-servico deve registrar o indicador de espera da rota sem forçar um skeleton genérico.');
check(/navigate\(target,\s*\{\s*replace:\s*true,\s*forceDocument:\s*false/.test(announcePage),
  'fluxo obrigatório deve preservar shell e usar guard replace interno.');
check(/mountPostService\(\);\s*const terminalState = await settleHydration\(hydration,\s*'ready',\s*\{\s*hasItems:\s*true\s*\}\)/.test(announcePage),
  'conteúdo só deve ser liberado após montagem e hydration.ready.');
check(/settleHydration\(hydration,\s*'error',\s*error\)/.test(announcePage),
  'falha do guard deve publicar erro recuperável pelo lifecycle compartilhado.');
check(/lifecycleApi\.guard\.begin/.test(accessService) && /lifecycleApi\.guard\.redirect/.test(accessService),
  'professional-access-service deve publicar o guard no ciclo de navegação canônico.');
check(/['"]\/anunciar-servico\.html['"]:\s*Object\.freeze/.test(hydrationCore),
  'page-hydration deve registrar contrato estrutural de anunciar-servico.');
check(/internalNavigation\s*&&\s*routeVisualMode\s*===\s*['"]direct['"]\)\s*return\s+false/.test(hydrationCore),
  'navegação interna direta deve dispensar skeleton genérico.');
check(/HYDRATION_BARRIER_ROUTES[\s\S]*['"]\/anunciar-servico\.html['"]/.test(stableRouter),
  'stable-shell deve aguardar settlement do guard de anunciar-servico.');
check(/['"]\/anunciar-servico\.html['"]:\s*\[['"]DokeInitPostService['"]\]/.test(stableRouter),
  'stable-shell deve reinicializar o guard ao entrar em anunciar-servico.');
check(!/if \(navigating\) return Promise\.resolve\(false\)/.test(stableRouter),
  'stable-shell não pode bloquear redirect de guard iniciado durante a hidratação da rota de origem.');
check(/var settlement = await waitForRouteSettlement\(path\);\s*if \(id !== navigationId\) return;/.test(stableRouter),
  'rota supersedida não pode publicar settlement obsoleto.');
check(/finally \{[\s\S]*if \(id === navigationId\) \{[\s\S]*navigating = false;/.test(stableRouter),
  'somente a navegação mais recente pode liberar o estado busy do shell.');
check(/['"]\/verificacao-profissional\.html['"]:\s*\[['"]DokeInitProfessionalVerification['"]\]/.test(stableRouter),
  'stable-shell deve reinicializar verificacao-profissional.');
check(/data-professional-verification-hydration-pending/.test(verificationHtml),
  'verificacao-profissional deve expor pending explícito de conta/contexto.');
check(!/data-professional-verification-hydration-skeleton/.test(verificationHtml),
  'verificacao-profissional não deve simular o formulário com skeleton genérico.');
check(/pendingSelectors:\s*['"]\[data-professional-verification-hydration-pending\]['"]/.test(verificationPage),
  'controller deve registrar o pending explícito de verificação.');
check(/skeletonMode:\s*['"]never['"]/.test(verificationPage) && /minDuration:\s*0/.test(verificationPage),
  'destino deve evitar skeleton de bootstrap e duração mínima artificial.');
check(verificationPage.indexOf('renderStatus(currentVerification);') < verificationPage.lastIndexOf('hydration && hydration.ready({ hasItems: true });'),
  'estado final da verificação deve ser renderizado antes de liberar o conteúdo.');

async function runtimeServiceContract() {
  let decision = { allowed: true, reason: 'allowed' };
  const guardCalls = [];
  const navigationCalls = [];
  let guardId = 0;
  const events = [];
  const document = {
    documentElement: { dataset: {} },
    dispatchEvent(event) { events.push(event); }
  };
  class CustomEvent {
    constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
  }
  const context = {
    console,
    CustomEvent,
    document,
    window: null,
    location: {
      pathname: '/anunciar-servico.html',
      search: '',
      href: 'https://doke.test/anunciar-servico.html',
      replace() { throw new Error('document replace não deveria ser usado com facade disponível'); }
    },
    URL,
    Promise,
    Object
  };
  context.window = context;
  context.Doke = {
    session: { getCurrentUser: () => ({ id: 'user-1' }) },
    permissions: {
      PROFESSIONAL_ACTIONS: { PUBLISH_SERVICE: 'publish_service' },
      evaluateProfessionalAccess(action, resolved) {
        return Object.assign({}, resolved, decision, { action });
      }
    },
    repositories: {
      professionalProfiles: { getByUserId: async () => ({ userId: 'user-1', status: 'active' }) },
      professionalIdentityVerifications: { getByUserId: async () => ({ userId: 'user-1', status: 'approved' }) }
    },
    navigationLifecycle: {
      guard: {
        begin(options) {
          guardId += 1;
          guardCalls.push({ state: 'pending', id: guardId, options });
          return guardId;
        },
        allow(id) { guardCalls.push({ state: 'allowed', id }); },
        redirect(id, target) { guardCalls.push({ state: 'redirecting', id, target }); },
        fail(id, error) { guardCalls.push({ state: 'error', id, error }); }
      }
    },
    navigation: {
      async go(target, options) {
        navigationCalls.push({ target, options });
        return true;
      }
    }
  };

  vm.runInNewContext(accessService, context, { filename: 'professional-access-service.js' });
  const service = context.Doke.services.professionalAccess;

  const allowed = await service.guardPage(service.ACTIONS.PUBLISH_SERVICE, {
    hardRedirect: false,
    source: 'contract-test'
  });
  assert.strictEqual(allowed.allowed, true, 'conta aprovada deve ser permitida');
  assert.deepStrictEqual(guardCalls.slice(0, 2).map(({ state, id }) => [state, id]), [['pending', 1], ['allowed', 1]]);
  assert.strictEqual(navigationCalls.length, 0, 'conta aprovada deve continuar na rota');

  decision = { allowed: false, reason: 'professional_verification_required' };
  const denied = await service.guardPage(service.ACTIONS.PUBLISH_SERVICE, {
    hardRedirect: false,
    source: 'contract-test'
  });
  assert.strictEqual(denied.allowed, false, 'conta sem verificação deve ser negada');
  assert.strictEqual(denied.redirect, 'verificacao-profissional.html', 'negação deve apontar para verificação profissional');
  assert.deepStrictEqual(guardCalls.slice(2, 4).map(({ state, id }) => [state, id]), [['pending', 2], ['redirecting', 2]]);
  assert.strictEqual(guardCalls[3].target, denied.redirect);
  assert.strictEqual(navigationCalls[0].target, denied.redirect);
  assert.strictEqual(navigationCalls[0].options.replace, true, 'guard deve substituir a rota bloqueada');
  assert.strictEqual(navigationCalls[0].options.forceDocument, false, 'negação interna deve preservar shell');
  assert.strictEqual(service.redirectFor({ reason: 'professional_access_denied' }), 'meu-perfil.html', 'guard deve possuir destino seguro');

  const readError = new Error('repository unavailable');
  context.Doke.repositories.professionalIdentityVerifications.getByUserId = async () => { throw readError; };
  await assert.rejects(service.guardPage(service.ACTIONS.PUBLISH_SERVICE, { hardRedirect: false }), (error) => error === readError);
  assert.strictEqual(navigationCalls.length, 1, 'falha do repositório deve preservar a rota atual');
  assert.strictEqual(guardCalls[4].state, 'pending');
  assert.ok(guardCalls.slice(5).some(({ state, id, error }) => state === 'error' && id === 3 && error === readError));
  assert.ok(events.some((event) => event.type === 'doke:professional-access-resolved'
    && event.detail.reason === 'professional_access_context_unavailable'), 'falha deve publicar motivo recuperável explícito');
}

runtimeServiceContract().then(() => {
  if (failures.length) {
    console.error('[test:professional-access-navigation-contract] falhou');
    failures.forEach((failure) => console.error(`- ${failure}`));
    process.exit(1);
  }
  console.log('[test:professional-access-navigation-contract] ok');
  console.log('- origem: skeleton estrutural + conteúdo fail-closed + erro recuperável');
  console.log('- guard: facade canônica + replace + fallback seguro');
  console.log('- destino: indicador de espera + zero duração mínima artificial');
}).catch((error) => {
  console.error('[test:professional-access-navigation-contract] falhou');
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
