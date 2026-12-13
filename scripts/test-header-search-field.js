'use strict';
// A lupa do topo abre um campo só em todas as páginas, com um ✕ que limpa e fecha.
const fs = require('fs'), assert = require('node:assert/strict');
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const css = read('assets/css/layout/header.css');
assert.match(css, /search-form:not\(\.is-active\):not\(\.is-open\):not\(\.is-expanded\)/);
assert.match(css, /body\[data-page\] \.app-header:has\(\.home-side-meta__search-form\.is-expanded\) \.home-side-meta__search \{/);
const app = read('assets/js/core/app.js');
assert.match(app, /const clearHeaderSearch = \(form\) =>/);
assert.match(app, /home-side-meta__search-close doke-close-button/);
console.log('PASS header search field');
