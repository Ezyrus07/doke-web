'use strict';
const fs = require('fs');
const assert = require('assert');
const vm = require('node:vm');
const repo = fs.readFileSync('assets/js/repositories/messages-repository.js', 'utf8');
const migration = fs.readFileSync('supabase/migrations/011_messages_shared_runtime.sql', 'utf8');
const config = fs.readFileSync('assets/js/core/supabase-config.js', 'utf8');
assert(repo.includes("REMOTE_CONVERSATIONS_TABLE = 'conversations'"));
assert(repo.includes("REMOTE_MESSAGES_TABLE = 'messages'"));
assert(repo.includes('fetchRemoteConversations'));
if (fs.existsSync('config/msg-001-a03-server-command-boundary.json')) {
  const service = fs.readFileSync('assets/js/services/message-service.js', 'utf8');
  assert(!repo.includes('saveRemote'));
  assert(service.includes('executeMessagesServerCommand'));
  assert(repo.includes('DOKE_MESSAGES_DIRECT_BROWSER_DML_BLOCKED'));
} else {
  assert(repo.includes('saveRemote'));
}
assert(repo.includes("data-doke-messages-provider"));
assert(repo.includes('syncPending'));
assert(config.includes('messagesEnabled: true'));
assert(migration.includes('conversation_participants_select'));
assert(migration.includes('message_sender_insert'));
assert(migration.includes('external_id'));
assert(migration.includes('attachments jsonb'));
const context = { window: {} };
vm.runInNewContext(repo, context);
const createdAt = '2026-12-20T09:00:00.000Z';
const lastMessageAt = '2026-12-20T10:00:00.000Z';
const conversation = context.window.Doke.repositories.messages.normalize({
  id: 'conversation-1',
  createdAt,
  lastMessageAt,
  updatedAt: '2026-12-20T12:00:00.000Z',
  messages: []
});
assert.strictEqual(conversation.createdAt, createdAt);
assert.strictEqual(conversation.lastMessageAt, lastMessageAt);
console.log('Messages Supabase repository contract: PASS');
