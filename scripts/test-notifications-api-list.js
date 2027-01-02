const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../assets/js/services/notification-service.js'), 'utf8');

function loadService(response, calls = []) {
  const window = { Doke: {
    session: { getCurrentUser: () => ({ id: 'recipient', role: 'professional' }) },
    repositoryBoundary: {
      getActiveProviderName: () => 'api',
      getDataProviderStatus: () => ({ apiReady: true }),
      list(resource, filters) {
        calls.push({ resource, filters });
        return Promise.resolve(response);
      }
    }
  } };
  vm.runInNewContext(source, { window });
  return window.Doke.services.notifications;
}

test('the notification service reads the staging API envelope', async () => {
  const notifications = [{ id: 'notice-1', targetUrl: 'mensagens.html?conversation=room-1' }];
  const calls = [];
  const service = loadService({ ok: true, data: { notifications } }, calls);

  assert.equal(await service.list({ dismissed: false, requireConfirmedList: true }), notifications);
  assert.equal(calls[0].resource, 'notifications');
  assert.equal(calls[0].filters.requireConfirmedList, undefined);
  assert.equal(await service.unreadCount('recipient'), 1);
  assert.equal(calls[1].filters.read, false);
  assert.equal(calls[1].filters.userId, 'recipient');
});

test('an empty notification list succeeds and an invalid response fails visibly', async () => {
  const empty = [];
  assert.equal(await loadService({ data: { notifications: empty } }).list(), empty);
  assert.equal(await loadService(empty).list(), empty);
  await assert.rejects(loadService({ data: {} }).list(), /Resposta de notificações inválida/);
});
