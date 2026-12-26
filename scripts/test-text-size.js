const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'assets/js/core/text-size.js'), 'utf8');

function run(stored, { blocked = false } = {}) {
  const attrs = {};
  const listeners = {};
  const toggle = { checked: false, closest: () => toggle };
  const storage = { value: stored };
  const document = {
    documentElement: {
      setAttribute: (name, value) => { attrs[name] = value; },
      removeAttribute: (name) => { delete attrs[name]; }
    },
    querySelectorAll: () => [toggle],
    addEventListener: (type, fn) => { listeners[type] = fn; }
  };
  const window = {
    localStorage: {
      getItem: () => { if (blocked) throw new Error('blocked'); return storage.value; },
      setItem: (_, value) => { if (blocked) throw new Error('blocked'); storage.value = value; }
    },
    addEventListener: () => {}
  };
  vm.runInNewContext(source, { window, document });
  return { attrs, listeners, toggle, storage };
}

const fresh = run(null);
assert.strictEqual(fresh.attrs['data-text-size'], undefined, 'sem escolha, letras normais');
fresh.toggle.checked = true;
fresh.listeners.change({ target: fresh.toggle });
assert.strictEqual(fresh.attrs['data-text-size'], 'large');
assert.strictEqual(fresh.storage.value, 'large');
fresh.toggle.checked = false;
fresh.listeners.change({ target: fresh.toggle });
assert.strictEqual(fresh.attrs['data-text-size'], undefined);

const saved = run('large');
assert.strictEqual(saved.attrs['data-text-size'], 'large', 'aplica antes da primeira pintura');
saved.listeners.DOMContentLoaded();
assert.strictEqual(saved.toggle.checked, true, 'a chave mostra a escolha');

const private_ = run(null, { blocked: true });
private_.toggle.checked = true;
private_.listeners.change({ target: private_.toggle });
assert.strictEqual(private_.attrs['data-text-size'], 'large', 'sem armazenamento, vale na visita');

assert(fs.readFileSync(path.join(root, 'assets/css/core/tokens.css'), 'utf8').includes('html[data-text-size="large"]'));
const missing = fs.readdirSync(root).filter((file) => file.endsWith('.html')).filter((file) => {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  return html.includes('header-auth-surface-early.js') && !html.includes('core/text-size.js');
});
assert.deepStrictEqual(missing, [], 'toda tela do site carrega a escolha');
assert(fs.readFileSync(path.join(root, 'configuracoes.html'), 'utf8').includes('data-text-size-toggle'));
console.log('PASS letras maiores');
