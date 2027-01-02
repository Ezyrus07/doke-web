// Lista longa tem campo para digitar, ignorando acentos, sem mexer no formulário em volta.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'assets/js/core/app.js'), 'utf8').replace(/\r\n/g, '\n');
const line = source.split('\n').find((text) => text.startsWith('const normalizeUiSelectText'));
const normalize = new Function(`${line}; return normalizeUiSelectText;`)();

assert.equal(normalize('  São João '), 'sao joao');
assert.match(source, /select\.options\.length > UI_SELECT_SEARCH_FROM/);
assert.match(source, /field\.addEventListener\("change", \(event\) => event\.stopPropagation\(\)\)/);
assert.match(source, /startsWith\(typed\)/);
assert.match(source, /matchMedia\("\(pointer: fine\)"\)/);
console.log('PASS ui select search');
