'use strict';
// A tela de erro é um cartão neutro como os outros, sem caixa vermelha nem contorno colorido.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const css = fs.readFileSync(path.join(__dirname, '..', 'assets/css/components/states/empty-state-system.css'), 'utf8');
const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter(([, selector]) => selector.trim() === '.doke-error-state:not([hidden])');
assert.ok(rules.length, 'a tela de erro precisa de uma regra própria');
for (const [, , body] of rules) assert.ok(!/danger/.test(body), 'a tela de erro não usa as cores de perigo');
console.log('PASS tela de erro neutra');
