'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const failures = [];
const assert = (condition, message) => { if (!condition) failures.push(message); };

const html = read('admin-verificacao.html');
const js = read('assets/js/pages/admin-verificacao.js');
const css = read('assets/css/pages/admin.css');

assert(/data-admin-review-pending/.test(html), 'admin-verificacao deve possuir pending explícito para guard e preparação.');
assert(/data-admin-review-skeleton aria-hidden="true"/.test(html), 'a análise deve possuir skeleton decorativo.');
assert(/\.admin-hydration\s*\{\s*display:\s*none/.test(css), 'o skeleton deve iniciar oculto durante a autorização.');
assert(/\[data-view-state="loading"\] \.admin-hydration\s*\{\s*display:\s*grid/.test(css), 'apenas a hidratação dos dados deve revelar o skeleton.');
assert(/data-admin-review-content[^>]*hidden/.test(html), 'conteúdo administrativo deve iniciar oculto.');
assert(/data-view-state="guard-pending"[^>]*aria-busy="true"/.test(html), 'boundary deve iniciar em guard-pending e busy.');
assert(/var pending = q\('\[data-admin-review-pending\]'\)/.test(js), 'controller deve controlar a superfície pending.');
assert(/'guard-pending': \['Validando acesso à análise'/.test(js), 'guard deve comunicar validação de acesso.');
assert(/loading: \['Preparando a análise de identidade'/.test(js), 'carregamento de dados deve ser distinguido do guard.');
assert(/redirecting: \['Redirecionando com segurança'/.test(js), 'redirecionamento deve possuir estado semântico próprio.');

if (failures.length) {
  console.error('Admin review pending state contract: FAIL');
  failures.forEach((failure) => console.error('- ' + failure));
  process.exit(1);
}
console.log('Admin review pending state contract: PASS');
