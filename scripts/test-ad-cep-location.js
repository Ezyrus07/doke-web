// O anúncio grava cidade e bairro a partir do CEP: é o que os filtros da busca leem.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const html = read('anunciar-servico.html');
const form = read('assets/js/pages/service-form-experience.js');

['serviceCep', 'serviceState', 'serviceCity', 'serviceNeighborhood'].forEach((name) => assert.match(html, new RegExp(`name="${name}"`)));
assert.match(form, /city: core\.normalize\(data\.get\('serviceCity'\)\)/);
assert.match(form, /neighborhood: core\.normalize\(data\.get\('serviceNeighborhood'\)\)/);
assert.doesNotMatch(form, /data\.get\('serviceCep'\)/);
assert.match(form, /cep\.required = !online && !placeText\(\)/);
console.log('PASS ad cep location');
