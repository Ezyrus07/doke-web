#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

const ROOT = process.cwd();
const pages = ['inicio.html', 'meu-perfil.html', 'configuracoes.html', 'pedidos.html', 'auth/cadastro.html', 'verificacao-profissional.html'];
const viewports = [
  { name: 'desktop', width: 1366, height: 768 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'mobile', width: 390, height: 844 }
];

function assert(value, message) {
  if (!value) throw new Error(message);
}

function extractPreloader(file) {
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const match = text.match(/<section\b[^>]*data-doke-document-preloader[^>]*>[\s\S]*?<\/section>/i);
  if (!match) throw new Error(`${file}: preloader markup not found`);
  return match[0].replace(/src=(['"])[^'"]+\1/i, 'src=""');
}

function inspect() {
    const node = document.querySelector('[data-doke-document-preloader]');
    const mark = node && node.querySelector(':scope > div');
    const rect = node && node.getBoundingClientRect();
    const markRect = mark && mark.getBoundingClientRect();
    const style = node && getComputedStyle(node);
    return {
      hidden: Boolean(node && node.hidden),
      ariaHidden: node?.getAttribute('aria-hidden'),
      entry: window.DokeNavigationLifecycle.entry.get(),
      lifecycle: window.DokeNavigationLifecycle.getSnapshot().document.state,
      visible: Boolean(node && !node.hidden && style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0),
      position: style && style.position,
      width: rect && rect.width,
      height: rect && rect.height,
      centerX: markRect && Math.abs((markRect.left + markRect.width / 2) - innerWidth / 2),
      centerY: markRect && Math.abs((markRect.top + markRect.height / 2) - innerHeight / 2),
      boot: document.documentElement.dataset.dokeDocumentBoot || ''
    };
}

async function main() {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
  const css = fs.readFileSync(path.join(ROOT, 'assets/css/components/feedback/document-preloader.css'), 'utf8');
  const runtime = fs.readFileSync(path.join(ROOT, 'assets/js/core/document-preloader.js'), 'utf8');
  const lifecycle = fs.readFileSync(path.join(ROOT, 'assets/js/core/navigation-lifecycle.js'), 'utf8');
  let scenarios = 0;
  try {
    for (const file of pages) {
      const preloader = extractPreloader(file);
      const reloadOnly = file === 'verificacao-profissional.html';
      assert(/data-doke-document-preloader-mode="reload"/.test(preloader) === reloadOnly, file + ': document entry policy drifted');
      for (const viewport of viewports) {
        const page = await browser.newPage({ viewport });
        const url = 'http://preloader.test/' + file;
        const html = '<!doctype html><html><head><style>' + css + '</style></head><body>'
          + preloader + '<main>Conteúdo</main><script>'
          + lifecycle + '\n' + runtime + '\nwindow.initialBoot = (' + inspect + ')();'
          + '\ndocument.addEventListener("doke:document-preloader-release", () => window.bootReleases = (window.bootReleases || 0) + 1);'
          + '</script></body></html>';
        await page.route('**/*', (route) => route.request().isNavigationRequest()
          ? route.fulfill({ body: html, contentType: 'text/html' })
          : route.abort());

        for (const entry of ['navigate', 'reload', 'internal']) {
          if (entry === 'reload') {
            await page.reload({ waitUntil: 'domcontentloaded' });
          } else {
            if (entry === 'internal') {
              await page.evaluate(() => sessionStorage.setItem('doke.internalRouteNavigation', String(Date.now())));
            }
            await page.goto(entry === 'internal' ? url + '?soft-entry' : url, { waitUntil: 'domcontentloaded' });
          }
          const label = [file, viewport.name, entry].join(' ');
          const initial = await page.evaluate(() => window.initialBoot);
          assert(initial.entry.mode === (entry === 'internal' ? 'internal' : 'hard-load'), label + ': unexpected entry mode');
          assert(initial.entry.navigationType === (entry === 'reload' ? 'reload' : 'navigate'), label + ': unexpected navigation type');
          const shouldShow = entry === 'reload' || (entry === 'navigate' && !reloadOnly);
          if (shouldShow) {
            assert(initial.visible && initial.boot === 'loading' && initial.lifecycle === 'booting', label + ': boot surface did not enter loading');
            assert(initial.position === 'fixed', label + ': boot surface is not fixed');
            assert(Math.abs(initial.width - viewport.width) <= 1, label + ': boot width mismatch');
            assert(Math.abs(initial.height - viewport.height) <= 1, label + ': boot height mismatch');
            assert(initial.centerX <= 2 && initial.centerY <= 2, label + ': mark is not centered');
          } else {
            assert(initial.hidden && !initial.visible && initial.boot === 'ready', label + ': unexpected document boot surface');
          }
          await page.waitForFunction(() => document.querySelector('[data-doke-document-preloader]').hidden);
          const ready = await page.evaluate(inspect);
          assert(ready.boot === 'ready' && ready.lifecycle === 'ready' && ready.ariaHidden === 'true', label + ': document boot did not settle');
          const releaseEvents = await page.evaluate(() => window.bootReleases || 0);
          assert(releaseEvents === Number(shouldShow), label + ': unexpected release event count');
          scenarios += 1;
        }
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }

  console.log('[global-document-preloader-visual] ok');
  console.log(`- scenarios: ${scenarios}`);
  console.log('- full viewport coverage, centered mark, release and internal-navigation suppression validated');
}

main().catch((error) => {
  console.error('[global-document-preloader-visual] failed');
  console.error(error.stack || error.message || error);
  process.exit(1);
});
