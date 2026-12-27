#!/usr/bin/env node
/*
  Doke frontend contract audit.
  Uso:
    node scripts/audit-frontend-contracts.js
    node scripts/audit-frontend-contracts.js --strict

  Sem --strict: gera relatório e sai com código 0.
  Com --strict: sai com código 1 se encontrar violação crítica.
*/

const fs = require('fs');
const path = require('path');
const { getLoadedCssAssets } = require('./lib/css-assets');

const root = process.cwd();
const strict = process.argv.includes('--strict');

const migratedPages = [
  'inicio.html',
  'resultados.html',
  'pedidos.html',
  'mensagens.html',
  'comunidade.html',
  'comunidade.html',
  'perfil.html',
  'carteira.html',
  'notificacoes.html',
  'configuracoes.html',
];

const requiredShellCss = 'assets/css/components/shell/mobile-app-shell.css';
const requiredShellJs = 'assets/js/components/mobile-app-shell.js';
const requiredUiCss = 'assets/css/components/ui/doke-ui-system.css';
const manifestPages = {
  'inicio.html': 'assets/css/pages/home.css',
  'resultados.html': 'assets/css/pages/search-results.css',
};

const deprecatedCssLinks = [
  'assets/css/components/navigation/mobile-chrome-lock.css',
  'assets/css/components/navigation/app-mobile-topbar.css',
  'assets/css/components/navigation/app-mobile-search.css',
  'assets/css/components/navigation/mobile-search-header-shared.css',
  'assets/css/components/shell/mobile-page-rhythm-contract.css',
  'assets/css/components/navigation/mobile-bottom-nav-system.css',
  'assets/css/components/navigation/bottom-nav.css',
  'assets/css/components/navigation/mobile-internal-header.css',
  'assets/css/components/navigation/header-mobile.css',
  'assets/css/components/navigation/app-mobile-header-contract.css',
];

const legacyClassHints = [
  'results-searchbar__',
  'home-search-hero__form',
  'home-search-hero__input',
  'doke-mobile-search',
  'app-mobile-topbar',
  'app-mobile-search',
];

const report = [];
let critical = 0;
let warning = 0;

function isDocumentedDeprecatedCss(file) {
  const docPath = path.join(root, 'docs/DEPRECATED-CSS.md');
  return fs.existsSync(docPath) && fs.readFileSync(docPath, 'utf8').includes(file);
}

function loadImportantDebtRegister() {
  const registerPath = path.join(root, 'config/important-debt-register.json');
  if (!fs.existsSync(registerPath)) return new Map();

  try {
    const register = JSON.parse(fs.readFileSync(registerPath, 'utf8'));
    const entries = Array.isArray(register.items) ? register.items : [];
    return new Map(entries.map((item) => [item.file, item]));
  } catch (error) {
    push('warning', 'config/important-debt-register.json', `Não foi possível ler o registro de dívida de !important: ${error.message}`);
    return new Map();
  }
}

function exists(file) {
  return fs.existsSync(path.join(root, file));
}

function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

function getDirectCssLinks(html) {
  const links = [];
  const linkPattern = /<link[^>]+rel=["']stylesheet["'][^>]+href=["']([^"']+)["'][^>]*>/g;
  let match;

  while ((match = linkPattern.exec(html))) {
    const href = match[1].split('?')[0];
    if (!/^https?:\/\//i.test(href)) links.push(href);
  }

  return links;
}

function getRootHtmlPages() {
  return fs.readdirSync(root)
    .filter((file) => file.endsWith('.html'))
    .sort();
}

function collectLoadedCssForPages(pages) {
  const loaded = new Set();

  for (const page of pages) {
    if (!exists(page)) continue;
    for (const asset of getLoadedCssAssets(read(page), root)) {
      loaded.add(asset);
    }
  }

  return loaded;
}

function push(level, file, message) {
  if (level === 'critical') critical += 1;
  if (level === 'warning') warning += 1;
  report.push({ level, file, message });
}

function listFiles(dir, exts) {
  const base = path.join(root, dir);
  if (!fs.existsSync(base)) return [];
  const out = [];

  function walk(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        walk(full);
      } else if (exts.some((ext) => entry.name.endsWith(ext))) {
        out.push(path.relative(root, full).replace(/\\/g, '/'));
      }
    }
  }

  walk(base);
  return out;
}

for (const page of migratedPages) {
  if (!exists(page)) {
    push('warning', page, 'Página migrada não encontrada neste pacote.');
    continue;
  }

  const html = read(page);
  const loadedCssAssets = getLoadedCssAssets(html);
  const directCssLinks = getDirectCssLinks(html);
  const pageManifest = manifestPages[page];

  if (pageManifest) {
    const expectedLinks = [
      'assets/css/components/feedback/document-preloader.css',
      'assets/css/core/index.css',
      ...(page === 'resultados.html' ? ['assets/css/layout/page-rail-authority.css'] : []),
      'assets/css/pages/app-shell.css',
      pageManifest,
    ];
    const matchesManifestContract = directCssLinks.length === expectedLinks.length
      && expectedLinks.every((link, index) => directCssLinks[index] === link);

    if (!matchesManifestContract) {
      push('critical', page, `Deve carregar somente os CSS base e o manifesto da pÃ¡gina: ${expectedLinks.join(', ')}.`);
    }
  }

  if (!loadedCssAssets.includes(requiredShellCss)) {
    push('critical', page, 'Não carrega o CSS oficial do Mobile App Shell.');
  }

  if (!html.includes(requiredShellJs)) {
    push('critical', page, 'Não carrega o JS oficial do Mobile App Shell.');
  }

  if (!loadedCssAssets.includes(requiredUiCss)) {
    push('critical', page, 'Não carrega o CSS oficial do Doke UI System.');
  }


  for (const deprecated of deprecatedCssLinks) {
    if (loadedCssAssets.includes(deprecated)) {
      push('critical', page, `Carrega CSS depreciado de chrome mobile: ${deprecated}`);
    }
  }

  for (const hint of legacyClassHints) {
    if (html.includes(hint)) {
      push('warning', page, `Ainda contém classe legada que deve ser removida depois da validação: ${hint}`);
    }
  }
}

const projectHtmlPages = getRootHtmlPages();
const loadedCssAssets = collectLoadedCssForPages(projectHtmlPages);
const importantDebtRegister = loadImportantDebtRegister();
let registeredImportantFiles = 0;
let registeredImportantUses = 0;
let activeRegisteredImportantFiles = 0;
let activeRegisteredImportantUses = 0;
let dormantRegisteredImportantFiles = 0;
let dormantRegisteredImportantUses = 0;

const cssFiles = listFiles('assets/css', ['.css']);
for (const file of cssFiles) {
  const css = read(file);

  const importantCount = (css.match(/!important/g) || []).length;
  if (importantCount > 0) {
    const registeredDebt = importantDebtRegister.get(file);
    const maxAllowed = registeredDebt ? Number(registeredDebt.maxAllowed) : 0;

    if (registeredDebt && importantCount <= maxAllowed) {
      registeredImportantFiles += 1;
      registeredImportantUses += importantCount;

      if (loadedCssAssets.has(file)) {
        activeRegisteredImportantFiles += 1;
        activeRegisteredImportantUses += importantCount;
      } else {
        dormantRegisteredImportantFiles += 1;
        dormantRegisteredImportantUses += importantCount;
      }
    } else if (registeredDebt && importantCount > maxAllowed) {
      push('warning', file, `Contém ${importantCount} uso(s) de !important; orçamento registrado permite ${maxAllowed}. Auditar aumento antes de aceitar.`);
    } else {
      push('warning', file, `Contém ${importantCount} uso(s) de !important sem registro em config/important-debt-register.json.`);
    }
  }

  if (/stage-|hotfix-|lock/i.test(file) && !isDocumentedDeprecatedCss(file)) {
    push('warning', file, 'Nome sugere CSS emergencial. Verificar se deve entrar em DEPRECATED-CSS.md.');
  }

  if (/border-radius:\s*(?:[0-9]+px|[0-9.]+rem)/.test(css) && !file.includes('doke-ui-system.css') && !file.includes('mobile-app-shell.css')) {
    push('warning', file, 'Define radius literal. Preferir tokens do Doke UI System para evitar variação visual.');
  }
}

const lines = [];
lines.push('# Relatório de auditoria frontend');
lines.push('');
lines.push(`Gerado em: ${new Date().toISOString()}`);
lines.push('');
lines.push(`Críticos: ${critical}`);
lines.push(`Avisos: ${warning}`);
lines.push(`Dívida !important registrada: ${registeredImportantUses} uso(s) em ${registeredImportantFiles} arquivo(s)`);
lines.push(`Dívida !important ativa carregada por HTML raiz: ${activeRegisteredImportantUses} uso(s) em ${activeRegisteredImportantFiles} arquivo(s)`);
lines.push(`Dívida !important dormente no pacote: ${dormantRegisteredImportantUses} uso(s) em ${dormantRegisteredImportantFiles} arquivo(s)`);
lines.push('');
if (!report.length) {
  lines.push('Nenhuma violação encontrada.');
} else {
  for (const item of report) {
    lines.push(`- **${item.level.toUpperCase()}** — \`${item.file}\`: ${item.message}`);
  }
}

const outputDir = path.join(root, 'docs/validation');
fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(path.join(outputDir, 'frontend-contract-audit-report.md'), lines.join('\n') + '\n');

console.log(lines.join('\n'));

if (strict && critical > 0) {
  process.exit(1);
}
