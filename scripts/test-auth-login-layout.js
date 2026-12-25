// O login mudou de aparência; estes pontos ligam a tela ao auth.js e não podem sumir.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const login = read('auth/login.html');

['data-auth-login', 'id="email-login"', 'id="senha-login"', 'data-toggle-password="senha-login"',
  'id="remember-login"', 'data-auth-feedback', 'data-auth-submit', 'href="esqueci-senha.html"',
  'href="cadastro.html"'].forEach((hook) => assert.ok(login.includes(hook), `login sem ${hook}`));

// Apple e Google ainda não existem: ficam desativados e explicados.
const providers = login.match(/<button class="auth-provider[^>]*>[^<]*<small>em breve<\/small>/g) || [];
assert.strictEqual(providers.length, 2);
providers.forEach((button) => assert.match(button, /type="button" disabled/));

// Os nomes dos campos continuam disponíveis para leitor de tela.
['E-mail', 'Senha'].forEach((name) => assert.ok(login.includes(`<span class="sr-only">${name}</span>`)));

assert.match(read('assets/css/pages/auth-foundation.css'), /auth\/entry-sheet\.css\?v=/);
assert.doesNotMatch(read('assets/css/pages/auth/entry-sheet.css'), /!important/);

const signup = read('auth/cadastro.html');
['data-auth-signup', 'id="usuario-cadastro"', 'id="nome-cadastro"', 'id="email-cadastro"', 'id="senha-cadastro"',
  'data-username-hint', 'data-password-strength', 'data-strength-label', 'data-confirmation-panel',
  'data-auth-feedback', 'data-auth-submit'].forEach((hook) => assert.ok(signup.includes(hook), `cadastro sem ${hook}`));
// Confirmar o e-mail é uma etapa própria, fora do formulário.
assert.ok(signup.indexOf('</form>') < signup.indexOf('data-confirmation-panel'), 'confirmação dentro do formulário');
assert.strictEqual((signup.match(/data-strength-bar/g) || []).length, 4);
assert.strictEqual((signup.match(/class="auth-provider [^>]*type="button" disabled/g) || []).length, 2);

// Recuperação usa o mesmo desenho: sem logo nem texto extra dentro da faixa.
const recovery = read('auth/esqueci-senha.html');
['data-auth-password-recovery', 'id="recovery-email"', 'data-auth-password-reset', 'id="reset-password"',
  'id="reset-password-confirmation"', 'data-auth-reset-fields', 'data-auth-reset-invalid']
  .forEach((hook) => assert.ok(recovery.includes(hook), `recuperação sem ${hook}`));
assert.doesNotMatch(recovery, /auth-mark|auth-eyebrow/);

console.log('auth login layout: ok');
