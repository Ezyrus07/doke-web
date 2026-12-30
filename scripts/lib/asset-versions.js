// Quem pede cada arquivo, e com qual ?v=. Endereços diferentes para o mesmo arquivo fazem o navegador baixar duas vezes.
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..', '..');
const REFERENCE = /(["'(])([^"'()\s?]+\.(?:css|js))(?:\?v=([\w.-]+))?(?=["')])/g;

function files() {
  const found = fs.readdirSync(root).filter((name) => name.endsWith('.html'));
  const walk = (folder) => fs.readdirSync(path.join(root, folder), { withFileTypes: true }).forEach((entry) => {
    const name = folder + '/' + entry.name;
    if (entry.isDirectory()) { if (entry.name !== 'css-build') walk(name); } else if (/\.(css|js)$/.test(name)) found.push(name);
  });
  walk('assets');
  return found;
}

// 'assets/css/x.css' -> Map(versão -> [quem pede]); sem versão, a chave é ''.
function assetVersions() {
  const known = new Set(files()), all = new Map();
  for (const file of known) {
    const source = fs.readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '');
    for (const [, , address, version = ''] of source.matchAll(REFERENCE)) {
      // Sem versão num script é a carga de reserva, de um arquivo que a página já costuma trazer.
      if (!version && file.endsWith('.js')) continue;
      const target = [path.posix.join(path.posix.dirname(file), address), path.posix.normalize(address.replace(/^\//, ''))].find((name) => known.has(name));
      if (!target) continue;
      const versions = all.get(target) || all.set(target, new Map()).get(target);
      versions.set(version, [...(versions.get(version) || []), file]);
    }
  }
  return all;
}

// A versão em uso de um arquivo. Sem uma só versão não há o que conferir, então falha.
function currentVersion(asset) {
  const versions = [...(assetVersions().get(asset)?.keys() || [])];
  if (versions.length !== 1 || !versions[0]) throw new Error(asset + ' precisa de uma versão só; tem: ' + (versions.map((version) => version || 'sem versão').join(', ') || 'nenhuma'));
  return versions[0];
}

module.exports = { assetVersions, currentVersion };
