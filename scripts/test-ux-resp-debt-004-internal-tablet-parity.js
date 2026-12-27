#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'assets/css/layout/page-rail-authority.css'), 'utf8');
const anchor = '/* Tablet portrait internal rail authority.';
const start = css.indexOf(anchor);
const end = css.indexOf('@media (min-width: 761px) and (max-width: 1024px)', start);
assert.ok(start >= 0, 'internal tablet authority segment start must exist');
assert.ok(end > start, 'internal tablet authority segment end must follow its start');
const segment = css.slice(start, end);
assert.equal((segment.match(/--doke-rail-max:\s*572px;/g) || []).length, 1, 'internal tablet rail max must be exactly 572px');
assert.equal((segment.match(/--doke-header-height:\s*64px;/g) || []).length, 1, 'internal tablet header height must be exactly 64px');
assert.equal((segment.match(/--doke-rail-max:\s*560px;/g) || []).length, 0, 'legacy 560px rail must not remain in internal tablet segment');
assert.equal((segment.match(/--doke-header-height:\s*70px;/g) || []).length, 0, 'legacy 70px header must not remain in internal tablet segment');

console.log('[ux-resp-debt-004] canonical internal tablet rail passed');
