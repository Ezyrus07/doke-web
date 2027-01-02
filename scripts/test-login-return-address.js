// Depois de entrar ou criar conta, a pessoa volta para a tela que estava tentando abrir.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

assert.match(read('assets/js/services/professional-access-service.js'), /'auth\/login\.html\?next=' \+ encodeURIComponent\(root\.location\.pathname \+ root\.location\.search\)/);
assert.doesNotMatch(read('assets/js/services/professional-access-service.js'), /login\.html\?return=/);
const auth = read('assets/js/pages/auth.js');
assert.match(auth, /a\[href="login\.html"\], a\[href="cadastro\.html"\]/);
assert.match(auth, /etapa=confirmar" \+ \(back \? "&next=" \+ encodeURIComponent\(back\)/);
console.log('PASS login return address');
