'use strict';
// Como no WhatsApp: na conversa direta a foto só aparece dentro do balão de áudio.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '../assets/js/pages/mensagens.js'), 'utf8');
const uses = source.match(/\$\{renderMessageAuthorAvatar\(/g) || [];
assert.strictEqual(uses.length, 1, 'a foto é montada num lugar só');
assert.match(source, /message\.type === "audio" \? `<div class="message-bubble__voice">\$\{renderMessageAuthorAvatar\(/);
assert.doesNotMatch(source, /message-row has-author-avatar/);
console.log('PASS avatar only on audio');
