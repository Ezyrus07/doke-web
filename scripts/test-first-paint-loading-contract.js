#!/usr/bin/env node
/*
 * First paint/loading contract guard.
 * Loading/skeleton/ready states may add visual placeholders, but they must not
 * change card geometry after the first render. Component anatomy remains in the
 * component CSS; page/pattern CSS owns only rails, gaps and section layout.
 */
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');

const ROOT = process.cwd();
const CSS_ROOTS = ['assets/css'];
const JS_ROOTS = ['assets/js'];
const CARD_SELECTORS = [
  'doke-ad-card',
  'publication-card',
  'service-card',
  'video-card',
  'worker-card',
  'professional-showcase-card',
  'doke-review-card',
  'review-card'
];
const STATE_RE = /(?:is-|data-|aria-)?(?:loading|loaded|ready|skeleton|pending|hydrated|media-loading|media-ready|changing)/i;
const GEOMETRY_PROPS = [
  'width', 'min-width', 'max-width', 'inline-size', 'min-inline-size', 'max-inline-size',
  'height', 'min-height', 'max-height', 'block-size', 'min-block-size', 'max-block-size',
  'padding', 'padding-inline', 'padding-block', 'margin', 'margin-inline', 'margin-block',
  'display', 'visibility', 'position', 'inset', 'top', 'right', 'bottom', 'left',
  'overflow', 'overflow-x', 'overflow-y', 'grid-template', 'grid-template-rows',
  'grid-template-columns', 'flex', 'flex-basis', 'aspect-ratio', 'transform'
];
const CSS_ALLOWLIST = new Set([
  'assets/css/components/states/component-loading-contract.css',
  'assets/css/components/states/list-states.css'
]);

// Exact, out-of-flow overlays and separately rendered skeleton card geometry.
const PLACEHOLDER_GEOMETRY = [
  {
    file: 'assets/css/components/cards/ad-card.css',
    selector: '.doke-ad-card.is-media-skeleton .doke-ad-card__media::before',
    values: { position: 'absolute', inset: '0' }
  },
  {
    file: 'assets/css/components/portfolio-post.css',
    selector: '.doke-worker-card > .video-card__loading',
    values: { position: 'absolute', inset: '0', 'inline-size': '100%', 'block-size': '100%' }
  },
  {
    file: 'assets/css/components/cards/profile-service-owner-card.css',
    selector: '.profile-service-card--skeleton :is(.profile-service-card__top, .profile-service-card__command)',
    values: { 'min-block-size': 'var(--control-height-md)' }
  },
  ...[
    ['', { 'min-block-size': '200px' }],
    [' .doke-ad-card__footer > .doke-ad-card__cta', { 'inline-size': '92px' }],
    [' .doke-ad-card__footer > .doke-ad-card__price', { 'inline-size': '72px', 'block-size': '18px', 'min-block-size': '0' }]
  ].map(([suffix, values]) => ({
    file: 'assets/css/components/cards/search-results-service-card-contract.css',
    selector: '.search-results-body .results-layout[data-results-mode="services"] .results-grid > .doke-ad-card--search-result.is-skeleton' + suffix,
    values
  })),
  {
    file: 'assets/css/components/cards/search-results-service-card-contract.css',
    selector: '.doke-ad-card--search-result.is-skeleton .doke-ad-card__category',
    values: { display: 'none' }
  }
];

// Moderation modifies an existing card and still requires contextual evidence.
const CONTEXT_GEOMETRY = [
  {
    file: 'assets/css/components/cards/profile-service-owner-card.css',
    selector: 'body[data-page="perfil-profissional"][data-profile-mode="owner-edit"] .profile-service-card--owner.is-moderation-pending-review',
    values: { position: 'relative', overflow: 'hidden' }
  }
];
let contextProofCurrent;
function hasCurrentContextProof() {
  if (contextProofCurrent !== undefined) return contextProofCurrent;
  try {
    const proofText = fs.readFileSync(path.join(__dirname, 'fixtures/first-paint-context-proof.json'));
    if (createHash('sha256').update(proofText).digest('hex') !== '747aee193bdb3849b422f6d449f76921ce5b9068d91285390c157e06049d021c') {
      return (contextProofCurrent = false);
    }
    const proof = JSON.parse(proofText.toString('utf8'));
    const inputs = Object.entries(proof.inputs);
    contextProofCurrent = inputs.length > 0 && inputs.every(([file, hash]) =>
      createHash('sha256').update(fs.readFileSync(path.join(ROOT, file))).digest('hex') === hash);
  } catch {
    contextProofCurrent = false;
  }
  return contextProofCurrent;
}

function isProvenContextDeclaration(file, selector, body, prop) {
  const matchesRule = (entry) => entry.file === file && entry.selector === selector;
  const provenContext = CONTEXT_GEOMETRY.find(matchesRule);
  const context = PLACEHOLDER_GEOMETRY.find(matchesRule) || (provenContext && hasCurrentContextProof() ? provenContext : null);
  if (!context || !Object.hasOwn(context.values, prop)) return false;
  const values = [...body.matchAll(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'gi'))];
  return values.length > 0 && values.every((match) => match[1].trim() === context.values[prop]);
}

function walk(dir, predicate, out = []) {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return out;
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const file = path.join(full, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      walk(path.relative(ROOT, file), predicate, out);
    } else if (predicate(file)) {
      out.push(path.relative(ROOT, file).replace(/\\/g, '/'));
    }
  }
  return out;
}

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '');
}

function findCssViolations() {
  const violations = [];
  const files = CSS_ROOTS.flatMap((root) => walk(root, (file) => file.endsWith('.css')));

  for (const file of files) {
    const text = stripComments(fs.readFileSync(path.join(ROOT, file), 'utf8'))
      .replace(/@(?:import|charset|namespace|layer)\b[^;{}]*;/gi, '');
    const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
    let match;
    while ((match = ruleRe.exec(text))) {
      const selector = match[1].trim().replace(/\s+/g, ' ');
      const body = match[2];
      const positiveSelector = selector.replace(/:not\([^()]*\)/g, '');
      if (!STATE_RE.test(positiveSelector)) continue;
      if (!CARD_SELECTORS.some((token) => selector.includes(token))) continue;
      if (CSS_ALLOWLIST.has(file)) continue;

      const props = GEOMETRY_PROPS.filter((prop) => {
        const re = new RegExp(`(?:^|;)\\s*${prop.replace(/-/g, '\\-')}\\s*:`, 'i');
        return re.test(body) && !isProvenContextDeclaration(file, selector, body, prop);
      });

      if (props.length) {
        violations.push({ file, selector, props });
      }
    }
  }

  return violations;
}

function findJsViolations() {
  const violations = [];
  const files = JS_ROOTS.flatMap((root) => walk(root, (file) => file.endsWith('.js')));
  const mutatingStateClass = /classList\.(?:add|toggle)\(([^)]*(?:loading|ready|skeleton|pending|hydrated|changing)[^)]*)\)/gi;

  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    let match;
    while ((match = mutatingStateClass.exec(text))) {
      const before = text.slice(Math.max(0, match.index - 320), match.index + match[0].length + 180);
      const context = before.replace(/\s+/g, ' ');
      if (/worker-preview-open|is-previewing|is-playing|is-active|comments-visible/.test(match[1])) continue;
      if (!CARD_SELECTORS.some((token) => context.includes(token))) continue;
      violations.push({ file, call: match[0].replace(/\s+/g, ' '), context: context.slice(0, 260) });
    }
  }

  return violations;
}

function assertRendererContract() {
  const file = 'assets/js/renderers/render-loading-state.js';
  const full = path.join(ROOT, file);
  if (!fs.existsSync(full)) return [{ file, reason: 'missing renderer file' }];
  const text = fs.readFileSync(full, 'utf8');
  const required = [
    'preserveLayout',
    "root.dataset.loadingContract === 'preserve-layout'",
    "root.setAttribute('aria-busy', 'true')",
    "root.dataset.viewState = 'loading'"
  ];
  return required.filter((needle) => !text.includes(needle)).map((needle) => ({ file, reason: `missing ${needle}` }));
}

const cssViolations = findCssViolations();
const jsViolations = findJsViolations();
const rendererViolations = assertRendererContract();
const violations = [
  ...cssViolations.map((v) => `${v.file}: state selector mutates geometry (${v.props.join(', ')}) -> ${v.selector}`),
  ...jsViolations.map((v) => `${v.file}: JS adds/toggles loading-like state class -> ${v.call}`),
  ...rendererViolations.map((v) => `${v.file}: ${v.reason}`)
];

if (violations.length) {
  console.error('[first-paint-loading-contract] failed');
  violations.slice(0, 80).forEach((item) => console.error(`- ${item}`));
  if (violations.length > 80) console.error(`...and ${violations.length - 80} more`);
  process.exit(1);
}

console.log('[first-paint-loading-contract] ok');
console.log('- loading/skeleton card states do not mutate geometry outside the state contract');
console.log('- renderLoadingState supports preserve-layout mode for component lists');
