#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const headerPath = path.join(rootDir, 'assets/css/layout/header.css');

assert.ok(fs.existsSync(headerPath), 'shared header authority must exist');

const header = fs.readFileSync(headerPath, 'utf8');
const mediaStart = '@media (min-width: 561px) and (max-width: 760px) {';
const mediaEnd = '/* Tablet drawer trigger boundary.';
const start = header.indexOf(mediaStart);
const end = header.indexOf(mediaEnd, start);

assert.ok(start >= 0, '561–760 shared header media boundary must exist');
assert.ok(end > start, 'tablet drawer boundary must follow the 561–760 header authority');

const tabletBlock = header.slice(start, end);
assert.match(
  tabletBlock,
  /body\[data-page\]\.has-global-header\s*\{[^}]*--doke-header-location-width-tablet:\s*min\(176px,\s*34vw\);/,
  'location width token must be shared by all global-header pages at 561–760',
);
assert.match(
  tabletBlock,
  /body\[data-page\]\.has-global-header\s+\.app-header\s+\.home-side-meta__location\s*\{[^}]*inline-size:\s*var\(--doke-header-location-width-tablet\);[^}]*width:\s*var\(--doke-header-location-width-tablet\);[^}]*min-inline-size:\s*var\(--doke-header-location-width-tablet\);[^}]*max-inline-size:\s*var\(--doke-header-location-width-tablet\);[^}]*flex:\s*0\s+1\s+var\(--doke-header-location-width-tablet\);/,
  'shared location pill must own width/min/max/flex geometry at 561–760',
);
assert.doesNotMatch(
  tabletBlock,
  /body\[data-page="home"\]\.has-global-header\s*\{[^}]*--doke-header-location-width-tablet:/,
  'home-only frame tokens must no longer own the shared location width token',
);
assert.match(
  tabletBlock,
  /body\[data-page="home"\]\.has-global-header\s*\{[^}]*--doke-header-height:\s*66px;[^}]*--doke-header-control-size:\s*42px;[^}]*--doke-header-profile-height:\s*46px;[^}]*--doke-header-avatar-size:\s*36px;/,
  'home-only frame geometry must remain scoped to home',
);
assert.match(
  tabletBlock,
  /body\[data-page="home"\]\.has-global-header\s+\.app-header\s+\.home-side-meta__location\s*\{[^}]*display:\s*inline-flex;[^}]*justify-content:\s*center;[^}]*overflow:\s*hidden;/,
  'home-only presentation behavior must remain scoped to home',
);
assert.doesNotMatch(
  tabletBlock,
  /body\[data-page\]\.has-global-header\s+\.app-header\s+\.home-side-meta__location\s*\{[^}]*(?:display:\s*none|visibility:\s*hidden)/,
  'shared width promotion must not change location visibility',
);

console.log('[ux-resp-debt-003] shared tablet location pill authority passed');
