'use strict';
// O erro do servidor no cadastro vira uma frase em português, sem texto técnico.
const assert = require('node:assert/strict');
const fs = require('node:fs');

const source = fs.readFileSync('assets/js/services/auth-service.js', 'utf8').replace(/\r\n/g, '\n');
const body = source.match(/const signUpErrorMessage = [\s\S]*?\n  };\n/)[0];
const text = new Function(`${body}; return signUpErrorMessage;`)();

assert.match(text({ status: 429, code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' }), /e-mail de confirmação/);
assert.match(text({ status: 429, message: 'too many requests' }), /muitas tentativas/);
assert.match(text({ status: 422, message: 'User already registered' }), /Já existe uma conta/);
assert.match(text({ status: 503, message: 'upstream' }), /não respondeu/);
assert.doesNotMatch(text({ status: 400, message: 'Signups not allowed for this instance' }), /Signups/);
assert(source.includes('throw new Error(signUpErrorMessage(error))'));
console.log('PASS signup-error-message');
