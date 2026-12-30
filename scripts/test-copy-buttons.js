// "Copiado" só aparece quando o aparelho copiou mesmo.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const works = { writeText: async () => {} }, refuses = { writeText: async () => { throw new Error('NotAllowedError'); } };

async function invite(clipboard) {
  const source = read('assets/js/pages/comunidade-interna.js');
  const start = source.indexOf('  async function copyInviteCode'), end = source.indexOf('\n  }\n', start) + 5;
  assert.ok(start > 0, 'os dois botões de convite usam a mesma cópia');
  const button = { textContent: 'Copiar' };
  const context = vm.createContext({ navigator: { clipboard }, window: { setTimeout() {} }, button });
  await vm.runInContext(source.slice(start, end) + "copyInviteCode(button, 'ABC', 'Copiar')", context);
  return button.textContent;
}

async function pix(clipboard) {
  const source = read('assets/js/pages/pagamento-profissional.js');
  const start = source.indexOf("copyPixButton.addEventListener('click'"), end = source.indexOf('\n    });\n', start) + 9;
  let click;
  const button = { textContent: 'Copiar código Pix', addEventListener: (name, run) => { click = run; } };
  vm.runInNewContext(source.slice(start, end), { copyPixButton: button, clearModalError() {}, pixCode: { textContent: 'abc' }, navigator: { clipboard }, window: { setTimeout() {} } });
  await click();
  return button.textContent;
}

(async () => {
  assert.strictEqual(await invite(works), 'Copiado');
  assert.strictEqual(await invite(refuses), 'Não copiou');
  assert.strictEqual(await invite(undefined), 'Não copiou');
  assert.strictEqual(await pix(works), 'Código copiado');
  assert.strictEqual(await pix(refuses), 'Código disponível acima');
  assert.strictEqual(await pix(undefined), 'Código disponível acima', 'navegador sem cópia não diz que copiou');
  console.log('Copy buttons: PASS');
})().catch((error) => { console.error(error); process.exitCode = 1; });
