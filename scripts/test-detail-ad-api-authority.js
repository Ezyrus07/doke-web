'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

async function main() {
  const window = {};
  vm.runInNewContext(fs.readFileSync('assets/js/services/api-repository-provider.js', 'utf8'), { window });

  const service = { id: 'public-service', title: 'Serviço publicado' };
  const offline = new Error('Temporary service failure');
  const calls = [];
  window.Doke.services = {
    services: {
      async getById(id) {
        calls.push(id);
        if (id === 'offline') throw offline;
        return id === service.id ? service : null;
      }
    }
  };

  const provider = window.Doke.createApiRepositoryProvider();
  assert.equal((await provider.getPageData('detalhe-anuncio', { serviceId: service.id })).service, service);
  assert.equal((await provider.getPageData('detalhe-anuncio', { serviceId: 'absent' })).service, null);
  assert.equal((await provider.getPageData('detalhe-anuncio', {})).service, null);
  await assert.rejects(provider.getPageData('detalhe-anuncio', { serviceId: 'offline' }), (error) => error === offline);
  assert.deepEqual(calls, [service.id, 'absent', 'offline']);
  console.log('Detail API authority passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
