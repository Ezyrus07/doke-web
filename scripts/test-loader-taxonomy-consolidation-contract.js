'use strict';

const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');

const pendingPages = [
  ['configuracoes.html', 'data-settings-hydration-pending', 'data-settings-hydration-skeleton'],
  ['orcamento.html', 'data-budget-hydration-pending', 'data-budget-hydration-skeleton'],
  ['tornar-profissional.html', 'data-professional-onboarding-hydration-pending', 'data-professional-onboarding-hydration-skeleton'],
  ['verificacao-profissional.html', 'data-professional-verification-hydration-pending', 'data-professional-verification-hydration-skeleton']
];

const hardLoadControllers = [
  'assets/js/pages/mensagens.js',
  'assets/js/pages/notificacoes.js',
  'assets/js/pages/pedidos.js',
  'assets/js/pages/carteira.js',
  'assets/js/pages/search-results.js',
  'assets/js/pages/detalhe-anuncio-data-controller.js'
];

const failures = [];
for (const [file, pendingAttr, obsoleteSkeletonAttr] of pendingPages) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const pendingTag = source.match(new RegExp('<[^>]+\\b' + pendingAttr + '(?=[\\s=>])[^>]*>'))?.[0];
  const controller = fs.readFileSync(path.join(root, 'assets/js/pages', file.replace(/\.html$/, '.js')), 'utf8');
  if (!controller.includes('[' + pendingAttr + ']') || !/skeletonMode:\s*['"]never['"]/.test(controller)) {
    failures.push(file + ': o controlador deve usar a região pending sem replay de skeleton de rota');
  }
  if (!pendingTag) failures.push(`${file}: pending state ausente (${pendingAttr})`);
  if (!pendingTag?.includes('doke-page-hydration-skeleton')) failures.push(`${file}: região pending canônica ausente`);
  if (source.includes(obsoleteSkeletonAttr)) failures.push(`${file}: skeleton obsoleto ainda presente (${obsoleteSkeletonAttr})`);
}

for (const file of hardLoadControllers) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const skeleton = file.endsWith('/mensagens.js')
    ? /skeletonMode:\s*options\.retry\s*===\s*true\s*\|\|\s*hasDirectLink\s*\?\s*['"]always['"]\s*:\s*['"]hard-load['"]/
    : /skeletonMode:\s*['"]hard-load['"]/;
  if (!skeleton.test(source)) failures.push(`${file}: política hard-load ausente`);
  if (source.includes("skeletonMode: 'route-and-document'")) failures.push(`${file}: política route-and-document ainda ativa`);
  // Notifications reveal the ready surface once authentication and data both settle.
  if (file.endsWith('/notificacoes.js')) {
    if (!/readyPolicy:\s*['"]after-skeleton['"]/.test(source)
      || !/waitFor:\s*\[[^\]]*['"]auth['"][^\]]*['"]local-notifications['"]/.test(source)) {
      failures.push(file + ': ready deve aguardar autenticação e notificações');
    }
  } else if (!source.includes('preserveReadyDuringHydration: true')) failures.push(`${file}: ready não é preservado durante revalidação`);
}

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log(`loader taxonomy consolidation contract: ${pendingPages.length + hardLoadControllers.length} targets passed`);
