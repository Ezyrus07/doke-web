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

// Os filtros "Com garantia", "Atendimento emergencial" e "Online" leem estas marcas do anúncio.
['Garantia do serviço', 'Atende emergência'].forEach((value) => {
  assert.match(html, new RegExp(`data-value="${value}"`));
  assert.ok(form.includes(`selectedChecks.includes('${value}')`));
});
assert.match(form, /online: core\.normalize\(data\.get\('serviceMode'\)\)\.includes\('nline'\)/);
// O filtro vale pelos dias e horários do anúncio (conferido no banco).
assert.match(read("resultados.html"), /name="availableToday" \/>/);
console.log('PASS ad search flags');
