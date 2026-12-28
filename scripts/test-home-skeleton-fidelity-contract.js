'use strict';

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'inicio.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'assets/css/components/states/component-loading-contract.css'), 'utf8');
const professionalCardCss = fs.readFileSync(path.join(root, 'assets/css/components/cards/professional-showcase-card.css'), 'utf8');

const failures = [];
const expect = (condition, message) => { if (!condition) failures.push(message); };

expect(/<section class="home-search-hero doke-page-section" aria-label="Buscar serviços">/.test(html), 'Home search must render immediately without hydration-ready/hidden.');
expect(/<section class="home-catégories doke-page-section" aria-label="Categorias">/.test(html), 'Home categories must render immediately without hydration-ready/hidden.');
expect(!/<section class="home-search-hero[^>]*data-home-hydration-ready/.test(html), 'Static search must not be controlled by data hydration.');
expect(!/<section class="home-catégories[^>]*data-home-hydration-ready/.test(html), 'Static categories must not be controlled by data hydration.');
expect(/data-home-hydration-skeleton aria-label="Carregando conteúdo recomendado"/.test(html), 'Skeleton must describe remote recommended content, not the whole page.');
expect((html.match(/doke-page-hydration-skeleton__home-ad-card/g) || []).length === 8, 'Home skeleton must reserve four featured and four more-service ad-card slots.');
expect((html.match(/doke-page-hydration-skeleton__home-media-card/g) || []).length === 5, 'Home skeleton must reserve five vertical worker-card slots.');
expect((html.match(/doke-page-hydration-skeleton__home-publication-card/g) || []).length === 4, 'Home skeleton must reserve four publication-card slots.');
expect((html.match(/doke-page-hydration-skeleton__home-professional-card/g) || []).length === 5, 'Home skeleton must reserve five professional-card slots.');
expect((html.match(/doke-page-hydration-skeleton__home-chip(?:\"|\s)/g) || []).length === 5, 'More-services skeleton must reserve the filter-chip rail.');
expect(/data-home-skeleton-region="publications"/.test(html), 'Skeleton must include the publications region.');
expect(/data-home-skeleton-region="more-services"/.test(html), 'Skeleton must include the more-services region.');
expect(/data-home-skeleton-region="professionals"/.test(html), 'Skeleton must include the professionals region.');
expect(!/doke-page-hydration-skeleton__search-pill/.test(html), 'Home skeleton must not imitate the static search surface.');
expect(/home-grid--ads[\s\S]*grid-template-columns: repeat\(4/.test(css), 'Desktop ad skeleton grid must match the four-card rail density.');
expect(/home-media-card[\s\S]*aspect-ratio: 9 \/ 14/.test(css), 'Media skeleton must use the vertical worker-card proportion.');
expect(/home-grid--publications[\s\S]*grid-template-columns: repeat\(4/.test(css), 'Publication skeleton must match the four-card desktop rail.');
expect(/\.doke-page-hydration-skeleton__home-professional-card\s*\{[^}]*min-block-size:\s*var\(--showcase-card-height,\s*232px\)/.test(css), 'Professional skeleton must consume the shared card height.');
expect(/\.professional-showcase-card\s*\{[^}]*min-block-size:\s*var\(--showcase-card-height\)/.test(professionalCardCss), 'The ready card must consume the same height.');
for (const height of ['224px', '252px', '232px']) {
  expect(professionalCardCss.includes('--showcase-card-height: ' + height), 'A responsive professional-card height is missing: ' + height);
}
expect(/@media \(max-width: 560px\)[\s\S]*home-grid--featured > \* \{\s*flex: 0 0 min\(280px, calc\(100vw - 96px\)\)/.test(css), 'Mobile featured skeleton must be a horizontal rail with the ad-card width.');

if (failures.length) {
  console.error('[home-skeleton-fidelity-contract] FAIL');
  failures.forEach((failure) => console.error('- ' + failure));
  process.exit(1);
}

console.log('[home-skeleton-fidelity-contract] OK');
