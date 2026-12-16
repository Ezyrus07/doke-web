'use strict';
// Quem usa o repositório de comentários tem de pedir pelo nome que ele exporta.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const [, exported] = read('assets/js/repositories/publication-comments-repository.js').match(/root\.(Doke\w+)\s*=/);

for (const file of ['assets/js/pages/home/workers.js', 'assets/js/components/publication-modal.js']) {
  const used = read(file).match(/DokePublicationComments\w*/g);
  assert.ok(used, file + ': não usa o repositório');
  for (const name of used) assert.strictEqual(name, exported, file);
}
console.log('[publication-repository-name] ok');
