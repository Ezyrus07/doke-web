// O filtro de local aceita qualquer estado, usa o CEP de verdade e a busca vazia oferece uma área maior.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const data = read('assets/js/pages/search-data.js');

const states = data.match(/statés: \[([^\]]+)\]/)[1].split(',');
assert.equal(states.length, 27);
assert.doesNotMatch(data, /cepLookup/);
assert.match(data, /services\.postalCode\.lookup\(digits\)/);
assert.match(read('resultados.html'), /services\/postal-code-service\.js/);

const surface = read('assets/js/pages/search/server-results-surface.js');
const widerArea = new Function(`${surface.slice(surface.indexOf('function widerArea'), surface.indexOf('function setExploreLink'))}; return widerArea;`)();
const full = { state: 'BA', city: 'Salvador', neighborhood: 'Barra', categories: ['Pintura'] };

let step = widerArea(full);
assert.equal(step.label, 'Procurar na cidade toda');
assert.deepEqual(step.filters, { ...full, neighborhood: '' });
step = widerArea(step.filters);
assert.equal(step.label, 'Procurar no estado todo');
step = widerArea(step.filters);
assert.equal(step.label, 'Procurar em qualquer lugar');
assert.equal(widerArea(step.filters), null);
assert.equal(widerArea({}), null);
console.log('PASS search location filter');
