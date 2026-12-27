#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const failures = [];
const expect = (value, message) => { if (!value) failures.push(message); };

const index = read('inicio.html');
const lifecycle = read('assets/js/core/navigation-lifecycle.js');
const preloader = read('assets/js/core/document-preloader.js');
const loadingCss = read('assets/css/components/states/component-loading-contract.css');
const router = read('assets/js/core/stable-shell-router.js');

expect(/home-search-hero doke-page-section" aria-label="Buscar serviços"/.test(index), 'Home search must be immediate.');
expect(/home-catégories doke-page-section" aria-label="Categorias"/.test(index), 'Home categories must be immediate.');
expect(!/home-search-hero[^>]*data-home-hydration-ready/.test(index), 'Home search must not depend on data hydration.');
expect(/aria-label="Carregando conteúdo recomendado"/.test(index), 'Home skeleton must describe remote content.');
expect(/html \.doke-page-hydration-skeleton\[hidden\]\s*\{\s*display:\s*none/.test(loadingCss), 'Shared hidden authority must be cascade-safe.');
expect(!/:where\(\.doke-page-hydration-skeleton\)\[hidden\]/.test(loadingCss), 'Zero-specificity hidden authority is forbidden.');
expect(/document:\s*0/.test(lifecycle) && /route:\s*0/.test(lifecycle), 'Navigation minimum durations must remain zero.');
expect(/MIN_VISIBLE_MS\s*=\s*0/.test(preloader), 'Document preloader minimum duration must remain zero.');

[
  '/inicio.html', '/mensagens.html', '/notificacoes.html', '/pedidos.html',
  '/carteira.html', '/resultados.html', '/detalhe-anuncio.html',
  '/pagamento-profissional.html', '/meu-perfil.html', '/perfil-cliente.html',
  '/perfil-profissional.html', '/comunidade.html'
].forEach((route) => expect(router.includes(`'${route}'`), `Stable shell direct hydration route missing: ${route}`));

const hardLoadControllers = [
  'assets/js/pages/mensagens.js', 'assets/js/pages/notificacoes.js',
  'assets/js/pages/pedidos.js', 'assets/js/pages/carteira.js',
  'assets/js/pages/search-results.js', 'assets/js/pages/detalhe-anuncio-data-controller.js',
  'assets/js/pages/pagamento-profissional.js', 'assets/js/pages/owner-profile-experience.js',
  'assets/js/pages/client-profile-experience.js', 'assets/js/pages/professional-profile-experience.js'
];
// A retry may explicitly use a skeleton; private account surfaces remain fail-closed.
const routePolicies = {
  'assets/js/pages/mensagens.js': /skeletonMode:\s*options\.retry === true \? 'always' : 'hard-load'/,
  'assets/js/pages/professional-profile-experience.js': /skeletonMode:\s*retry \? 'always' : 'hard-load'/,
  'assets/js/pages/owner-profile-experience.js': /skeletonMode:\s*'always'/
};
hardLoadControllers.forEach((file) => {
  const source = read(file);
  const mode = routePolicies[file] || /skeletonMode:\s*'hard-load'/;
  expect(mode.test(source), file + ': missing route-specific skeleton policy.');
  expect((source.match(/skeletonMode:/g) || []).length === 1, file + ': ambiguous skeleton policy.');
  expect(/minDuration:\s*0/.test(source), file + ': artificial minimum duration must remain zero.');
  if (file === 'assets/js/pages/notificacoes.js') {
    // A fresh route must not expose private ready content before account validation.
    expect(!/preserveReadyDuringHydration:\s*true/.test(source), file + ': do not reveal private content before account guard.');
    expect(/waitFor:\s*\['dom', 'auth', 'local-notifications'\]/.test(source), file + ': account and list readiness required.');
    const invalidate = source.indexOf('if (notificationsAccount !== nextAccount)');
    const clear = source.indexOf('localCards.length = 0;', invalidate);
    const hide = source.indexOf('hydration?.syncReady(false);', clear);
    const guard = source.indexOf('return accountAccess.guardPage({', hide);
    const allowed = source.indexOf('notificationsAccessAllowed = true;', guard);
    const refresh = source.indexOf('return refreshLocalNotifications();', allowed);
    expect(invalidate >= 0 && clear > invalidate && hide > clear && guard > hide && allowed > guard && refresh > allowed, file + ': account change must clear and hide old data before authorization and refresh.');
    expect(/setState\(hasItems \? 'refreshing' : 'loading'\)/.test(source), file + ': same-account refresh must preserve populated list.');
    expect(/if \(!current\(\)\) return false;/.test(source), file + ': stale account response fence missing.');
  } else {
    expect(/preserveReadyDuringHydration:\s*true/.test(source), file + ': must preserve ready content during hydration.');
  }
  if (file === 'assets/js/pages/owner-profile-experience.js') {
    expect(/revealReadyOnEmpty:\s*false/.test(source), file + ': unconfirmed owner surface must stay hidden.');
    expect(/hasItems: function \(\) \{ return boundary\.dataset\.ownerProfileConfirmed === 'true'; \}/.test(source), file + ': confirmed owner readiness required.');
    const guard = source.indexOf('return access.guardPage({');
    const confirm = source.indexOf('return confirmCurrentIdentity()', guard);
    const rendered = source.indexOf('Promise.resolve(alreadyRendered ? null : render(profile))', confirm);
    const ready = source.indexOf("boundary.dataset.ownerProfileConfirmed = 'true';", rendered);
    expect(guard >= 0 && confirm > guard && rendered > confirm && ready > rendered, file + ': owner identity and rendering must precede readiness.');
  }
});

if (failures.length) {
  console.error('[final-loading-baseline] FAIL');
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}
console.log('[final-loading-baseline] PASS');
console.log(`- hard-load controllers validated: ${hardLoadControllers.length}`);
console.log('- static Home controls, zero artificial latency, hidden authority and stable-shell route policy locked');
