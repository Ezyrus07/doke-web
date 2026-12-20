'use strict';

// Busca e Preferências ficam no cabeçalho, fora da seção da lista: o script
// da página precisa procurá-las no documento, ou os botões não respondem.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const html = read('notificacoes.html');
const script = read('assets/js/pages/notificacoes.js');
const section = html.slice(html.indexOf('data-notifications-page'), html.indexOf('</section>', html.lastIndexOf('data-notifications-settings-save')));

const queried = [...script.matchAll(/\broot\.querySelector(?:All)?\('\[(data-[a-z-]+)\]'\)/g)].map((match) => match[1]);
const outside = queried.filter((name) => {
  const attribute = new RegExp(`\\s${name}(?=[\\s=>/])`);
  return attribute.test(html) && !attribute.test(section);
});

assert.deepStrictEqual(outside, [], `controles fora da lista procurados só dentro dela: ${outside.join(', ')}`);
console.log('PASS notification header controls contract');
