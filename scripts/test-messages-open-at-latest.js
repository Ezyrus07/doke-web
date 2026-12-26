'use strict';
// Abrir uma conversa leva às últimas mensagens; atualizar só preserva a posição de quem subiu para ler.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '../assets/js/pages/mensagens.js'), 'utf8').replace(/\r\n/g, '\n');
const match = source.match(/  const resolveThreadScroll = [\s\S]*?;\n/);
assert.ok(match, 'resolveThreadScroll');
const resolve = new Function(`${match[0]}; return resolveThreadScroll;`)();

assert.strictEqual(resolve(undefined, false, false), 'end', 'outra conversa abre no fim');
assert.strictEqual(resolve('end', true, false), 'end', 'tocar na conversa leva ao fim');
assert.strictEqual(resolve('preserve', true, true), 'end', 'quem está no fim continua no fim');
assert.strictEqual(resolve('preserve', true, false), 'preserve', 'quem subiu para ler fica onde está');
assert.strictEqual(resolve(undefined, true, false), 'preserve');
assert.doesNotMatch(source, /scrollTo: "start"|resetThreadTop|scrollThreadToStart/);
assert.doesNotMatch(source, /'\.messages-thread__body'\)\n\s*\]\.filter/);
console.log('PASS messages open at latest');
