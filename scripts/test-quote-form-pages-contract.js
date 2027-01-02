'use strict';

// Toda página que abre o formulário de orçamento precisa ter por onde gravar o pedido.
// Sem a fronteira de repositórios antes do provedor da API, o site recusa o envio.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const pages = fs.readdirSync(root)
  .filter((name) => name.endsWith('.html'))
  .filter((name) => fs.readFileSync(path.join(root, name), 'utf8').includes('patterns/budget-modal.js'));

assert.ok(pages.length >= 2, 'esperava ao menos o anúncio e o perfil');

for (const page of pages) {
  const html = fs.readFileSync(path.join(root, page), 'utf8');
  const position = (script) => html.indexOf(`assets/js/${script}`);
  for (const script of ['services/repository-boundary.js', 'services/api-repository-provider.js', 'services/orders-service.js', 'core/runtime-config.js']) {
    assert.ok(position(script) >= 0, `${page} abre o orçamento e não carrega ${script}`);
  }
  assert.ok(
    position('services/repository-boundary.js') < position('services/api-repository-provider.js'),
    `${page}: a fronteira precisa vir antes do provedor da API, que se registra nela`
  );
}

console.log(`[quote-form-pages] OK: ${pages.join(', ')}`);
