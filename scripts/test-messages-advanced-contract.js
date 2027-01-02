const fs = require('fs');
const assert = require('node:assert/strict');
const js = fs.readFileSync('assets/js/pages/mensagens.js', 'utf8');
const css = fs.readFileSync('assets/css/pages/mensagens/advanced-messages.css', 'utf8');
const html = fs.readFileSync('mensagens.html', 'utf8');
const menu = fs.readFileSync('assets/js/components/chat-message-menu.js', 'utf8');
const required = [
  'DokeChatMenu.create',
  "if (action === 'reply') setReplyPreview(message)",
  'data-message-thread-open',
  'onReaction:',
  "if (action === 'forward')",
  "if (action === 'history')",
  'data-messages-advanced-search',
  'threadReplies',
  'editHistory',
  'reactions'
];
const missing = required.filter((token) => !js.includes(token));
if (missing.length) throw new Error(`Missing advanced message tokens: ${missing.join(', ')}`);
assert.match(html, /chat-message-menu\.js\?v=/);
assert.match(menu, /data-chat-menu-action/);
assert.match(menu, /data-chat-menu-reaction/);
assert.match(menu, /onAction\(action/);
assert.match(menu, /onReaction\(/);
if (!css.includes('.messages-thread-replies')) {
  throw new Error('Advanced message styles are incomplete.');
}
console.log('Messages advanced contract: OK');
