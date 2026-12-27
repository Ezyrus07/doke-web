#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

const ROOT = process.cwd();
const viewports = [
  { width: 1366, height: 768, name: 'desktop' },
  { width: 820, height: 1180, name: 'tablet' },
  { width: 390, height: 844, name: 'mobile' }
];
const routes = [
  { file: 'inicio.html', page: 'index', root: '[data-state-boundary="index"]', loadingType: 'skeleton', loading: '[data-home-hydration-skeleton]', ready: '[data-home-hydration-ready]' },
  { file: 'meu-perfil.html', page: 'meu-perfil', root: '[data-state-boundary="meu-perfil"]', loadingType: 'skeleton', loading: '[data-profile-hydration-skeleton]', ready: '[data-profile-hydration-ready]' },
  { file: 'perfil-cliente.html', page: 'perfil-cliente', root: '[data-state-boundary="perfil-cliente"]', loadingType: 'skeleton', loading: '[data-profile-hydration-skeleton]', ready: '[data-profile-hydration-ready]' },
  { file: 'configuracoes.html', page: 'configuracoes', root: '[data-state-boundary="configuracoes"]', loadingType: 'pending', loading: '[data-settings-hydration-pending]', ready: '[data-settings-hydration-ready]', readyMode: 'any' },
  { file: 'orcamento.html', page: 'orcamento', root: '[data-state-boundary="orcamento"]', loadingType: 'pending', loading: '[data-budget-hydration-pending]', ready: '[data-budget-hydration-ready]', readyMode: 'any' },
  { file: 'tornar-profissional.html', page: 'tornar-profissional', root: '[data-state-boundary="tornar-profissional"]', loadingType: 'pending', loading: '[data-professional-onboarding-hydration-pending]', ready: '[data-professional-onboarding-hydration-ready]', readyMode: 'any' },
  { file: 'verificacao-profissional.html', page: 'verificacao-profissional', root: '[data-state-boundary="verificacao-profissional"]', loadingType: 'pending', loading: '[data-professional-verification-hydration-pending]', ready: '[data-professional-verification-hydration-ready]', readyMode: 'any' }
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function cleanAssetPath(value) {
  return String(value || '').split('?')[0].split('#')[0];
}

function inlineCss(file, stack = new Set()) {
  const absolute = path.resolve(ROOT, file);
  if (!absolute.startsWith(ROOT) || !fs.existsSync(absolute)) return '';
  if (stack.has(absolute)) return '';
  stack.add(absolute);
  let css = fs.readFileSync(absolute, 'utf8');
  const base = path.dirname(absolute);
  css = css.replace(/@import\s+(?:url\()?['"]?([^'"\)\s;]+)['"]?\)?\s*([^;]*);/gi, (statement, href, media) => {
    if (/^(?:https?:|data:|\/\/)/i.test(href)) return '';
    const imported = path.resolve(base, cleanAssetPath(href));
    if (!imported.startsWith(ROOT) || !fs.existsSync(imported)) return '';
    const content = inlineCss(path.relative(ROOT, imported), stack);
    const condition = String(media || '').trim();
    return condition ? `@media ${condition}{${content}}` : content;
  });
  stack.delete(absolute);
  return css;
}

function prepareHtml(file) {
  let html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const css = [];
  html = html.replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>/gi, (tag, href) => {
    if (!/^(?:https?:|\/\/)/i.test(href)) css.push(inlineCss(cleanAssetPath(href)));
    return '';
  });
  html = html.replace(/<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']stylesheet["'][^>]*>/gi, (tag, href) => {
    if (!/^(?:https?:|\/\/)/i.test(href)) css.push(inlineCss(cleanAssetPath(href)));
    return '';
  });
  html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  html = html.replace('</head>', `<style>${css.join('\n')}</style></head>`);
  return html;
}

async function inspect(page, route, phase) {
  return page.evaluate(({ route, phase }) => {
    const visible = (node) => {
      if (!node) return false;
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return !node.hidden && rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
    };
    const root = document.querySelector(route.root);
    const loadingSurface = document.querySelector(route.loading);
    const ready = Array.from(document.querySelectorAll(route.ready));
    const rootRect = root?.getBoundingClientRect();
    const loadingRect = loadingSurface?.getBoundingClientRect();
    return {
      phase,
      state: root?.dataset.pageHydration || root?.dataset.viewState || '',
      loadingVisible: visible(loadingSurface),
      readyVisible: ready.filter(visible).length,
      readyCount: ready.length,
      readyStates: ready.map((node) => ({
        className: node.className,
        hidden: node.hidden,
        hiddenAncestor: node.parentElement?.closest('[hidden]')?.className || '',
        display: getComputedStyle(node).display,
        visibility: getComputedStyle(node).visibility
      })),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      rootWidth: rootRect?.width || 0,
      rootLeft: rootRect?.left || 0,
      rootRight: rootRect?.right || 0,
      loadingWidth: loadingRect?.width || 0,
      loadingLeft: loadingRect?.left || 0,
      loadingRight: loadingRect?.right || 0,
      viewportWidth: document.documentElement.clientWidth
    };
  }, { route, phase });
}

async function main() {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
  const hydrationSource = fs.readFileSync(path.join(ROOT, 'assets/js/core/page-hydration.js'), 'utf8');
  const report = [];
  try {
    for (const route of routes) {
      const html = prepareHtml(route.file);
      for (const viewport of viewports) {
        const page = await browser.newPage({ viewport });
        await page.route(/^https?:\/\//, (route) => route.abort());
        await page.setContent(html, { waitUntil: 'domcontentloaded' });
        await page.addScriptTag({ content: hydrationSource });
        await page.evaluate((route) => {
          // O guard e o preloader do documento já resolveram no ponto em que
          // a hidratação da página assume a superfície de carregamento.
          document.documentElement.dataset.authGuard = 'authorized';
          document.documentElement.dataset.authRouteDecision = 'authorized';
          if (route.page === 'configuracoes' && matchMedia('(max-width: 1180px)').matches) {
            // Nos tamanhos estreitos, a pessoa já abriu a seção Perfil.
            document.body.classList.remove('settings-narrow-menu-mode', 'settings-mobile-menu-mode');
            document.body.classList.add('settings-narrow-panel-mode');
          }
          const contractApi = window.DokePageHydration;
          const mode = route.loadingType === 'skeleton' ? 'skeleton' : 'direct';
          const contract = contractApi.getRouteSkeletonContract('http://127.0.0.1/' + route.file);
          if (!contract || !contractApi.prepareRouteDocument(document, 'http://127.0.0.1/' + route.file, mode)) {
            throw new Error('Rota ausente no contrato de hidratação: ' + route.file);
          }
          document.documentElement.dataset.dokeNavigationMode = 'stable-shell';
          contractApi.setRouteVisualMode(mode);
          const hydration = contractApi.create({
            page: route.page,
            root: route.root,
            skeletonSelectors: contract.skeleton,
            pendingSelectors: contract.pending,
            readySelectors: contract.ready,
            skeletonMode: route.loadingType === 'skeleton' ? 'route-and-document' : 'never',
            waitFor: 'fixture',
            hasItems: () => true
          });
          window.__hydrationUnderTest = hydration;
          hydration.start();
        }, route);
        await page.locator(route.root + '[data-page-hydration="hydrating"]').waitFor({ state: 'attached' });
        const loading = await inspect(page, route, 'loading');
        assert(loading.loadingVisible, `${route.file} ${viewport.name}: ${route.loadingType} surface is not visible while loading`);
        assert(loading.readyVisible === 0, `${route.file} ${viewport.name}: ready content leaked during loading`);
        assert(loading.overflow <= 1, `${route.file} ${viewport.name}: loading surface caused horizontal overflow (${loading.overflow}px)`);
        assert(loading.rootWidth > 0, `${route.file} ${viewport.name}: state boundary has no geometry`);
        assert(loading.loadingWidth > 0 && loading.loadingLeft >= -1 && loading.loadingRight <= loading.viewportWidth + 1,
          `${route.file} ${viewport.name}: loading surface does not fit the viewport`);

        await page.evaluate((route) => {
          // Meu Perfil revela os dados somente após a confirmação da conta dona.
          if (route.page === 'meu-perfil') document.querySelector(route.root).dataset.ownerProfileConfirmed = 'true';
          if (route.page === 'configuracoes') {
            const panels = document.querySelector(route.ready);
            panels.removeAttribute('data-settings-panel-skeleton');
            panels.inert = false;
          }
          window.__hydrationUnderTest.mark('fixture');
        }, route);
        await page.locator(route.root + '[data-page-hydration="ready"]').waitFor({ state: 'attached' });
        const ready = await inspect(page, route, 'ready');
        assert(!ready.loadingVisible, `${route.file} ${viewport.name}: loading surface remains visible after ready`);
        if (route.readyMode === 'any') {
          assert(ready.readyVisible > 0, `${route.file} ${viewport.name}: no responsive ready surface was revealed`);
        } else {
          assert(ready.readyVisible === ready.readyCount && ready.readyCount > 0,
            `${route.file} ${viewport.name}: ready content was not fully revealed: ${JSON.stringify(ready.readyStates)}`);
        }
        assert(ready.overflow <= 1, `${route.file} ${viewport.name}: ready page caused horizontal overflow (${ready.overflow}px)`);
        report.push({ file: route.file, viewport: viewport.name, loading, ready });
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  console.log('[shared-page-hydration-visual] ok');
  console.log(`- scenarios: ${report.length}`);
  console.log('- skeleton/pending surfaces, ready visibility and horizontal overflow validated after route preparation');
}

main().catch((error) => {
  console.error('[shared-page-hydration-visual] failed');
  console.error(error.stack || error.message || error);
  process.exit(1);
});
