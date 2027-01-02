#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHarness } = require('./test-ux-home-001-index-controller');

async function main() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'inicio.html'), 'utf8');
  const sources = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((match) => match[1]);
  const scriptIndex = (file) => {
    const matches = sources.filter((source) => source.split('?')[0] === file);
    assert.equal(matches.length, 1, `inicio.html deve carregar ${file} uma vez.`);
    assert(new URL(matches[0], 'https://doke.test/').searchParams.get('v'), `${file} deve ser versionado.`);
    return sources.indexOf(matches[0]);
  };
  assert(scriptIndex('assets/js/pages/home/public-services.js') < scriptIndex('assets/js/pages/index-data-controller.js'));

  const home = createHarness({ serviceCount: 7 });
  await home.api.load(home.root);
  assert.deepEqual(home.catalogLifecycle, ['loading', 'render:7', 'ready']);
  assert.equal(home.root.regions['featured-services'].list.children.length, 6);
  assert.equal(home.root.regions['more-services'].list.children.length, 1);

  assert.equal(await home.publicServices.init(), 7);
  assert.equal(home.serviceCalls(), 1, 'Inicializar serviços com um payload confirmado deve reutilizar a carga.');
  assert.deepEqual(home.catalogLifecycle, ['loading', 'render:7', 'ready']);

  home.setServices(8);
  await home.api.retryServices();
  assert.equal(home.serviceCalls(), 2);
  assert.deepEqual(home.catalogLifecycle.slice(3), ['render:8', 'ready']);
  assert.equal(home.root.regions['more-services'].list.children.length, 2);

  const empty = createHarness({ serviceCount: 0 });
  await empty.api.load(empty.root);
  assert.deepEqual(empty.catalogLifecycle, ['loading', 'render:0', 'empty']);
  console.log('Home service render-before-reveal contract passed.');
}

main().catch((error) => {
  console.error('Home service render-before-reveal contract failed.', error);
  process.exitCode = 1;
});
