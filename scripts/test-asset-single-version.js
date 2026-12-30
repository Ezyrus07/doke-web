// Um arquivo, um endereço: versões diferentes baixam duas vezes, e a esquecida fica guardada por um ano no aparelho.
const assert = require('node:assert');
const { assetVersions } = require('./lib/asset-versions');
const all = assetVersions();
assert.ok(all.size > 500, 'leu poucos arquivos: ' + all.size);
const split = [...all].filter(([, versions]) => versions.size > 1)
  .map(([asset, versions]) => asset + ': ' + [...versions].map(([version, users]) => (version || 'sem versão') + ' em ' + users[0]).join('; '));
assert.deepStrictEqual(split, [], 'o mesmo arquivo com mais de uma versão');
console.log('Asset versions: PASS (' + all.size + ')');
