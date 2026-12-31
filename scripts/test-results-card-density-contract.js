#!/usr/bin/env node
/*
 * Result card density contract guard.
 * Resultados usa o mesmo cartão do resto do site: pode mandar nas colunas, mas não
 * cria um formato próprio nem redefine as partes do doke-ad-card no CSS da página.
 */
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const reportsDir = path.join(rootDir, 'reports');
const reportJson = path.join(reportsDir, 'results-card-density-contract-report.json');
const reportMd = path.join(reportsDir, 'results-card-density-contract-report.md');

const files = {
  renderer: 'assets/js/components/public-service-card.js',
  component: 'assets/css/components/cards/ad-card.css',
  pageDensity: 'assets/css/pages/search-results/filter-toggle-density.css',
};

function read(rel) {
  return fs.readFileSync(path.join(rootDir, rel), 'utf8');
}

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

const failures = [];

const renderer = read(files.renderer);
if (!renderer.includes('doke-ad-card--simple') || renderer.includes('doke-ad-card--results')) {
  failures.push({
    file: files.renderer,
    contract: 'one public card',
    message: 'Results must render the same doke-ad-card--simple card as the rest of the site.',
  });
}

const component = stripComments(read(files.component));
if (component.includes('doke-ad-card--results')) {
  failures.push({
    file: files.component,
    contract: 'one public card',
    message: 'The card component must not keep a results-only variant.',
  });
}

const pageDensity = stripComments(read(files.pageDensity));
const forbiddenPageAnatomy = [
  '.doke-ad-card__media',
  '.doke-ad-card__body',
  '.doke-ad-card__footer',
  '.doke-ad-card__cta',
];
for (const selector of forbiddenPageAnatomy) {
  if (pageDensity.includes(selector)) {
    failures.push({
      file: files.pageDensity,
      contract: 'page composition boundary',
      message: `Page density CSS must not target card anatomy selector ${selector}; use --doke-ad-results-* tokens instead.`,
    });
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  status: failures.length ? 'FAIL' : 'PASS',
  files,
  forbiddenPageAnatomy,
  failures,
};

fs.mkdirSync(reportsDir, { recursive: true });
fs.writeFileSync(reportJson, `${JSON.stringify(report, null, 2)}\n`);

const lines = [
  '# Results card density contract report',
  '',
  `Generated at: ${report.generatedAt}`,
  `Status: **${report.status}**`,
  '',
  '## Scope',
  '',
  `- Renderer: ${files.renderer}`,
  `- Component authority: ${files.component}`,
  `- Page density/composition: ${files.pageDensity}`,
  '',
  '## Contract',
  '',
  '- Result ad cards are the same shared card used everywhere.',
  '- `assets/css/components/cards/ad-card.css` owns the card anatomy.',
  '- Page CSS controls grid columns only.',
  '',
  '## Failures',
  '',
];

if (!failures.length) {
  lines.push('No failures.');
} else {
  lines.push('| file | contract | message |', '|---|---|---|');
  for (const failure of failures) {
    lines.push(`| ${failure.file} | ${failure.contract} | ${failure.message.replace(/\|/g, '\\|')} |`);
  }
}
fs.writeFileSync(reportMd, `${lines.join('\n')}\n`);

console.log(`Results card density contract: ${report.status}`);
console.log(`Failures: ${failures.length}`);
console.log(`Report: ${path.relative(rootDir, reportMd)}`);
if (failures.length) process.exitCode = 1;
