#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const ROOT = process.cwd();
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const html = read('inicio.html');
const home = read('assets/js/pages/home.js');

const scriptSources = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((match) => match[1]);
const scriptIndex = (file) => {
  const matches = scriptSources.filter((source) => source.split('?')[0] === file);
  assert.equal(matches.length, 1, `Home must load ${file} exactly once.`);
  assert(new URL(matches[0], 'https://doke.test/').searchParams.get('v'), `${file} must be versioned.`);
  return scriptSources.indexOf(matches[0]);
};

assert.equal((html.match(/data-catégory-track/g) || []).length, 1, 'Home must preserve exactly one Category scroll track.');
assert.equal((html.match(/data-catégory-arrow="prev"/g) || []).length, 1, 'Home must preserve one previous Category arrow.');
assert.equal((html.match(/data-catégory-arrow="next"/g) || []).length, 1, 'Home must preserve one next Category arrow.');
assert.equal((html.match(/data-rail-arrow/g) || []).length, 0, 'UX-HOME-003 must not invent generic rail arrows.');

const stateIndex = scriptIndex('assets/js/pages/home/rail-scroll-state.js');
const controllerIndex = scriptIndex('assets/js/pages/home/rail-scroll-controller.js');
const homeIndex = scriptIndex('assets/js/pages/home.js');
assert(stateIndex < controllerIndex, 'Pure rail state must load before the DOM controller.');
assert(controllerIndex < homeIndex, 'Rail controller must load before home.js consumes it.');

assert.equal((home.match(/DokeHomeRailScroll\?\.create\(\{ signal \}\)/g) || []).length, 1, 'Home must compose exactly one route-scoped rail controller.');
assert.equal((home.match(/initHomeRailScroll\(\);/g) || []).length, 1, 'Home must initialize the rail controller exactly once per route lifecycle.');

for (const legacy of ['bindScrollRail', '[data-rail-arrow]', 'catégoryTrack', 'catégoryArrows', 'railArrows']) {
  assert.equal(home.includes(legacy), false, `Legacy rail authority must be removed from home.js: ${legacy}`);
}

assert.equal(home.includes('track.clientWidth * amountFactor'), false, 'Viewport-percentage scrolling must no longer be a Home authority.');

console.log('ux-home-003-integration-contract: ok');
console.log('- canonical script order, Category-only arrows, route lifecycle and legacy authority removal validated');
