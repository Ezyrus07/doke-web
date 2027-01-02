// Erro na tela é uma frase que a pessoa entende: nunca inglês, código ou nome de peça do sistema.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const load = (onLine = true) => {
  const window = {};
  new Function('window', 'navigator', read('assets/js/core/error-text.js'))(window, { onLine });
  return window.KontratErrorText;
};
const text = load(), own = 'Não foi possível salvar. Tente de novo.';

for (const message of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.', 'fetch failed']) {
  assert.strictEqual(text(new TypeError(message), own), 'Sem conexão com a internet. Confira e tente de novo.', message);
}
assert.strictEqual(load(false)(new Error('Qualquer coisa'), own), 'Sem conexão com a internet. Confira e tente de novo.');
assert.strictEqual(text(new Error('The operation timed out'), own), 'A internet está demorando. Tente de novo.');
for (const message of ['Orders API boundary indisponível.', 'Sandbox financeiro do staging indisponível.', 'DOKE_ORDER_NOT_FOUND', "Cannot read properties of undefined (reading 'id')",
  'new row violates row-level security policy for table "orders"', 'JWT expired', 'Unexpected token < in JSON at position 0', 'A autoridade financeira não confirmou a decisão do saque.', '[object Object]', '', undefined]) {
  assert.strictEqual(text({ message }, own), own, String(message));
}
// O que já é claro passa inteiro, com ou sem acento.
for (const message of ['Senha incorreta.', 'Este pedido já não pode ser cancelado.', 'Digite um e-mail válido para continuar.', 'Use uma nova senha mais forte.', 'O arquivo passa de 10 MB.']) {
  assert.strictEqual(text(new Error(message), own), message);
}
assert.strictEqual(text(null), 'Não deu certo agora. Tente de novo.', 'sempre há uma frase');

// Nenhuma tela mostra a mensagem crua. Mensagens tem dono próprio; a operação de pedidos é ferramenta da equipe.
const skip = /pages\/(mensagens|chat-[\w-]+|admin-order-operations)\.js$/;
const raw = [];
(function walk(folder) {
  for (const entry of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
    const file = folder + '/' + entry.name;
    if (entry.isDirectory()) walk(file);
    else if (file.endsWith('.js') && !skip.test(file)) read(file).split('\n').forEach((line, index) => {
      // Avisos entre peças (error: ...) não vão para a tela.
      if (file.includes('/pages/') && !/^\s*error: /.test(line) && /\berror\??\.message \|\| ['"][A-ZÀ-Ú]/.test(line)) raw.push(file + ':' + (index + 1));
      else if (/(textContent|innerText)\s*=[^=;]*\b(error|err)\??\.message|(alert|setFeedback|showToast|setStatus|showSubmissionStatus)\([^;]*\b(error|err)\??\.message/.test(line)
        && !/MESSAGES\[|\.message === /.test(line)) raw.push(file + ':' + (index + 1));
    });
  }
})('assets/js');
assert.deepStrictEqual(raw, [], 'mostra o erro como veio');

// Quem usa precisa encontrar a peça carregada antes.
const pages = [...fs.readdirSync(root), ...fs.readdirSync(path.join(root, 'auth')).map((name) => 'auth/' + name)].filter((name) => name.endsWith('.html'));
for (const page of pages) {
  const html = read(page), at = html.indexOf('core/error-text.js?v=');
  if (html.includes('core/session.js')) assert.ok(at > 0 && at < html.indexOf('core/session.js'), page + ' carrega error-text antes de tudo');
}
console.log('Error text: PASS');
