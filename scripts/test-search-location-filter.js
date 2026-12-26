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

// A lista de cidades vem do IBGE, uma vez por estado; se falhar, fica a lista que já havia e tenta de novo depois.
(async () => {
  const block = data.slice(data.indexOf('const cityRequests'), data.indexOf('const normalize ='));
  const calls = [];
  let fail = false;
  const fakeFetch = (url) => {
    calls.push(url);
    return fail ? Promise.reject(new Error('sem rede')) : Promise.resolve({ ok: true, json: () => Promise.resolve([{ nome: 'Salvador' }]) });
  };
  const options = { citiesByStaté: { SP: ['Campinas'] } };
  const loadCities = new Function('locationOptions', 'fetch', `${block}; return loadCities;`)(options, fakeFetch);

  assert.deepEqual(await loadCities('BA'), ['Salvador']);
  await loadCities('BA');
  assert.equal(calls.length, 1);
  assert.match(calls[0], /estados\/BA\/municipios/);
  assert.deepEqual(await loadCities(''), []);
  assert.deepEqual(await loadCities('../x'), []);
  fail = true;
  assert.deepEqual(await loadCities('SP'), ['Campinas']);
  fail = false;
  assert.deepEqual(await loadCities('SP'), ['Salvador']);
  console.log('PASS search city list');
})();

// Bairros oficiais (Censo): vêm pela cidade escolhida, sem o sufixo "Cidade - UF", em ordem.
(async () => {
  const block = data.slice(data.indexOf('const cityRequests'), data.indexOf('const normalize ='));
  const series = ['Pituba - Salvador - BA', 'Águas Claras - Salvador - BA'].map((nome) => ({ localidade: { nome } }));
  const fakeFetch = (url) => Promise.resolve({
    ok: true,
    json: () => Promise.resolve(url.includes('agregados')
      ? (url.includes('%5B1%5D') ? [{ resultados: [{ series }] }] : [])
      : [{ id: 1, nome: 'Salvador' }, { id: 2, nome: 'Sem Bairro' }])
  });
  const options = { citiesByStaté: {}, neighborhoodsByCity: {} };
  const load = new Function('locationOptions', 'fetch', `${block}; return loadNeighborhoods;`)(options, fakeFetch);
  assert.deepEqual(await load('BA', 'Salvador'), ['Águas Claras', 'Pituba']);
  assert.deepEqual(await load('BA', 'Sem Bairro'), []);
  assert.deepEqual(await load('BA', ''), []);
  console.log('PASS search neighborhood list');
})();
