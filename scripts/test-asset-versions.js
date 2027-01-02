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
  // Uma leitura de cada lado para todos os arquivos: endereço completo do arquivo -> versões pedidas.
  const read = (tree) => {
    const versions = new Map();
    for (const line of git('grep', '-o', '-E', '[^"\'( ]*[.](js|css)\\?v=[^"\')&]+', ...(tree ? [tree] : []), '--', ...sources).split(/\r?\n/).filter(Boolean)) {
      const [, source, ref] = line.slice(tree ? tree.length + 1 : 0).match(/^([^:]+):(.*)$/);
      const [link, version] = ref.split('?');
      // No CSS o endereço parte do próprio arquivo; nas páginas e no JS, da raiz do site.
      const target = path.posix.normalize(link.startsWith('.') || source.endsWith('.css') ? path.posix.join(path.posix.dirname(source), link) : link.replace(/^\//, ''));
      versions.set(target, (versions.get(target) || new Set()).add(version));
    }
    return versions;
  };
  const before = read(base);
  const now = read('');
  for (const file of changed) {
    for (const version of now.get(file) || []) if (before.get(file)?.has(version)) stale.push(file + '?' + version);
  }
  assert.deepStrictEqual([...new Set(stale)], [], 'mudou sem versão nova');
}
console.log('Asset versions: PASS');
