#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const contractPath = path.join(rootDir, 'assets/css/pages/ajuda/responsive-rail-contract.css');
const manifestPath = path.join(rootDir, 'assets/css/pages/ajuda-foundation.css');

assert.ok(fs.existsSync(contractPath), 'Ajuda responsive rail contract must exist');
assert.ok(fs.existsSync(manifestPath), 'Ajuda foundation manifest must exist');

const contract = fs.readFileSync(contractPath, 'utf8');
const manifest = fs.readFileSync(manifestPath, 'utf8');
const executableCss = contract.replace(/\/\*[\s\S]*?\*\//g, '');

assert.doesNotMatch(
  executableCss,
  /:root:has\(body\[data-page="ajuda"\]\)\s*\{[^}]*scrollbar-gutter:\s*auto;/,
  'Ajuda must inherit the shared stable viewport gutter',
);
assert.match(
  executableCss,
  /@media\s*\(min-width:\s*561px\)\s*and\s*\(max-width:\s*760px\)/,
  'Ajuda rail variant must be scoped to the proven 561–760 boundary',
);
assert.match(
  executableCss,
  /body\[data-page="ajuda"\]\.internal-shell-page\.has-global-header\s*\{[^}]*--doke-rail-max:\s*var\(--doke-visual-rail-max,\s*1360px\);[^}]*--doke-header-height:\s*64px;/,
  'Ajuda must select the canonical rail/header variant with tokens only',
);
assert.doesNotMatch(
  executableCss,
  /\.(?:app-header|home-side-meta|detail-standard-topbar|topbar-profile)(?:\b|__|--)/,
  'Ajuda composition CSS must not take ownership of shared header component anatomy',
);

const railImports = [...manifest.matchAll(/@import\s+url\(["']ajuda\/responsive-rail-contract\.css(?:\?[^"']*)?["']\)/g)];
assert.equal(railImports.length, 1, 'Ajuda must import the rail contract exactly once');
const headerImport = manifest.search(/@import\s+url\(["']\.\.\/layout\/header\.css(?:\?[^"']*)?["']\)/);
assert.ok(headerImport >= 0 && headerImport < railImports[0].index,
  'Ajuda composition must load after the shared header authority');
console.log('[ux-resp-debt-002] Ajuda shares scrollbar and header rail authority');
