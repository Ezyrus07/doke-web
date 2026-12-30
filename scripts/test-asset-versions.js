/* Arquivo com ?v= fica guardado no aparelho por um ano (vercel.json). Por isso, mudou o
   conteúdo, a versão precisa mudar, senão a pessoa continua com o arquivo velho. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
const rule = (config.headers || []).find((entry) => entry.source === '/assets/(.*)');
assert.ok(rule, 'vercel.json precisa guardar os arquivos versionados');
assert.deepStrictEqual(rule.has, [{ type: 'query', key: 'v' }], 'só quem tem versão fica guardado');
assert.deepStrictEqual(rule.headers, [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }]);

let base = '';
try { base = git('rev-parse', '--verify', '-q', 'origin/codex/kontrat-integration-001-experimental-local').trim(); } catch { }
if (base) {
  const changed = git('diff', '--name-only', '--diff-filter=M', base, '--', 'assets').split('\n').filter((file) => /\.(js|css)$/.test(file));
  const sources = ['*.html', 'assets/js', 'assets/css'];
  const stale = [];
  // Uma leitura de cada lado para todos os arquivos, separada pelo nome.
  const read = (tree) => {
    const byName = new Map();
    for (const ref of new Set(git('grep', '-h', '-o', '-E', '[^"\'( ]*[.](js|css)\\?v=[^"\')&]+', ...(tree ? [tree] : []), '--', ...sources).split('\n').filter(Boolean))) {
      const name = path.posix.basename(ref.split('?')[0]);
      byName.set(name, [...(byName.get(name) || []), ref]);
    }
    return byName;
  };
  const before = read(base);
  const now = read('');
  for (const file of changed) {
    const name = path.posix.basename(file);
    // Compara pelo fim do caminho, para não confundir arquivos de mesmo nome em pastas diferentes.
    const same = (ref) => file.endsWith(ref.split('?')[0].replace(/^(\.\.?\/|\/)+/, ''));
    const old = new Set((before.get(name) || []).filter(same));
    stale.push(...(now.get(name) || []).filter((ref) => same(ref) && old.has(ref)));
  }
  assert.deepStrictEqual([...new Set(stale)], [], 'mudou sem versão nova');
}
console.log('Asset versions: PASS');
