'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('@playwright/test');

const root = path.resolve(__dirname, '..');
const runScripts = new Set([
  'account-storage.js', 'configuracoes.js', 'notification-delivery.js', 'notification-toast.js',
  'notification-event.js', 'in-app-notifications.js', 'operational-event-toast.js',
  'browser-notification-bridge.js', 'session.js'
]);
const preferences = {
  messages: { type: 'message_received', category: 'messages' },
  mentions: { type: 'community-message-mention', category: 'messages' },
  reactions: { type: 'message_reaction', category: 'messages' },
  events: { type: 'community_event_reminder', category: 'communities' },
  social: { type: 'community_request_accepted', category: 'social' }
};

async function main() {
  const server = http.createServer((_request, response) => response.writeHead(404).end());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = await chromium.launch(process.env.DOKE_PLAYWRIGHT_EXECUTABLE_PATH
      ? { executablePath: process.env.DOKE_PLAYWRIGHT_EXECUTABLE_PATH }
      : {});
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    context.setDefaultTimeout(10000);
    await context.addInitScript(() => {
      const user = { id: 'notification-test-user', role: 'client', name: 'Conta de teste' };
      localStorage.setItem('doke.auth.session.v1', JSON.stringify({
        provider: 'mock', user, sessionStatus: 'active', accountStatus: 'active'
      }));
      window.Doke = { services: {
        accountAccess: { guardPage: async () => ({ allowed: true, user }) },
        profile: { readCurrentSettingsWorkspace: async () => ({ userId: user.id, profile: user, settings: {} }) }
      } };
      window.playedSounds = 0;
      window.AudioContext = class {
        createOscillator() {
          return { frequency: {}, connect: (gain) => gain, start: () => window.playedSounds++, stop() {} };
        }
        createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
      };
      window.browserNotices = [];
      window.Notification = class {
        static permission = 'granted';
        static requestPermission = async () => 'granted';
        constructor(title, options) { window.browserNotices.push({ title, options }); }
      };
    });
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin && (url.pathname.endsWith('.html') || runScripts.has(path.basename(url.pathname)))) {
        return route.fulfill({ path: path.join(root, url.pathname) });
      }
      return route.fulfill({ status: 200, body: '', contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript' });
    });
    const settings = await context.newPage();
    await settings.goto(origin + '/configuracoes.html');
    await settings.locator('[data-settings-tab="notifications"]').click();
    const setting = (key) => settings.locator('[data-notification-pref="' + key + '"]');

    const home = await context.newPage();
    await home.clock.install();
    await home.goto(origin + '/inicio.html');
    let sequence = 0;
    async function notify(page, payload) {
      const id = 'test-notice-' + ++sequence;
      return page.evaluate(async (notification) => {
        document.querySelectorAll('[data-operational-event-toast]').forEach((element) => element.remove());
        const result = await Doke.operationalEventToast.notifyEvent('doke:notification-created', { notification });
        return Boolean(result?.isConnected && result.textContent.includes(notification.title));
      }, { ...payload, id, title: id });
    }
    for (const [key, payload] of Object.entries(preferences)) {
      assert.equal(await notify(home, payload), true, key + ' enabled');
      await setting(key).uncheck();
      assert.equal(await notify(home, payload), false, key + ' disabled on the Home');
      assert.equal(await notify(home, { type: 'order_created', category: 'orders' }), true, 'order remains enabled');
      await setting(key).check();
      assert.equal(await notify(home, payload), true, key + ' re-enabled');
    }

    console.log('PASS category controls on Home');
    const priority = settings.locator('[data-notification-priority-min]');
    for (const [value, expected] of [['silent', [true, true, true]], ['normal', [false, true, true]], ['high', [false, false, true]]]) {
      await priority.selectOption(value);
      for (const [index, rank] of ['LOW', 'NORMAL', 'HIGH'].entries()) {
        assert.equal(await notify(home, { ...preferences.social, priority: rank }), expected[index], value + '/' + rank);
      }
    }
    await priority.selectOption('silent');

    const dnd = settings.locator('[data-notification-dnd-duration]');
    for (const value of ['60', '240', '480', '1440']) {
      await dnd.selectOption(value);
      const minutes = await settings.evaluate(() => Math.round((Doke.notificationDelivery.getPreferences().dndUntil - Date.now()) / 60000));
      assert.equal(minutes, Number(value));
      assert.equal(await notify(home, preferences.messages), false, 'DND ' + value);
    }
    assert.equal(await notify(home, { ...preferences.messages, priority: 'CRITICAL' }), true, 'urgent DND exception');
    assert.equal(await home.evaluate(() => Doke.notificationDelivery.getState().digestSize), 4);
    await setting('digest').uncheck();
    assert.equal(await home.evaluate(() => Doke.notificationDelivery.getState().digestSize), 0);
    assert.equal(await notify(home, preferences.messages), false, 'DND without digest');
    assert.equal(await home.evaluate(() => Doke.notificationDelivery.getState().digestSize), 0);
    await setting('digest').check();
    assert.equal(await notify(home, preferences.messages), false, 'DND queues after digest is enabled');
    await dnd.selectOption('0');
    await home.clock.fastForward(30000);
    await home.locator('[data-operational-event-toast]').filter({ hasText: '1 alertas acumulados' }).waitFor();
    assert.equal(await notify(home, preferences.messages), true, 'DND off');

    console.log('PASS priority, DND and digest');
    await home.evaluate(() => Doke.notificationDelivery.muteScope('muted-thread', 'Conversa de teste'));
    assert.equal(await notify(home, { ...preferences.messages, conversationId: 'muted-thread' }), false);
    assert.equal(await notify(home, { ...preferences.messages, conversationId: 'other-thread' }), true);
    await settings.reload();
    await settings.locator('[data-settings-tab="notifications"]').click();
    await settings.locator('[data-notification-unmute-scope="muted-thread"]').click();
    assert.deepEqual(await settings.evaluate(() => [...Doke.notificationDelivery.getPreferences().mutedScopes]), []);
    await home.waitForFunction(() => Doke.notificationDelivery.getPreferences().mutedScopes.length === 0);
    assert.equal(await notify(home, { ...preferences.messages, conversationId: 'muted-thread' }), true);
    await setting('mentions').uncheck();
    await home.reload();
    assert.equal(await notify(home, preferences.mentions), false, 'shared preference survives reload');
    await setting('mentions').check();

    console.log('PASS muted origins and persistence');
    const inbox = await context.newPage();
    await inbox.goto(origin + '/notificacoes.html');
    const foreground = () => inbox.evaluate((id) => ({
      shown: DokeInAppNotifications.show({ id, type: 'message_received', title: id }),
      sounds: window.playedSounds
    }), 'sound-' + ++sequence);
    assert.deepEqual(await foreground(), { shown: true, sounds: 1 });
    await setting('sound').uncheck();
    assert.deepEqual(await foreground(), { shown: true, sounds: 1 }, 'muted sound keeps the toast');

    await inbox.evaluate(async () => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      await DokeBrowserNotifications.enable();
    });
    const native = (type) => inbox.evaluate((payload) => DokeBrowserNotifications.present(payload),
      { ...type, eventId: 'native-' + ++sequence, title: 'Alerta' });
    const firstNative = await native(preferences.messages);
    assert.equal(firstNative.shown, true, JSON.stringify(firstNative));
    assert.equal(await inbox.evaluate(() => window.browserNotices.at(-1).options.silent), true);
    await setting('messages').uncheck();
    assert.equal((await native(preferences.messages)).reason, 'delivery-suppressed');
    assert.deepEqual(await foreground(), { shown: false, sounds: 1 });
    await setting('messages').check();
    await setting('sound').check();
    assert.deepEqual(await foreground(), { shown: true, sounds: 2 });

    console.log('PASS foreground audio and native message');
    for (const [key, payload] of Object.entries(preferences)) {
      await setting(key).uncheck();
      assert.equal((await native(payload)).reason, 'delivery-suppressed', key + ' native disabled');
      await setting(key).check();
      const result = await native(payload);
      assert.equal(result.shown, true, key + ' native enabled: ' + JSON.stringify(result));
    }
    await priority.selectOption('high');
    assert.equal((await native(preferences.messages)).reason, 'delivery-suppressed', 'native priority');
    await priority.selectOption('silent');
    await dnd.selectOption('60');
    assert.equal((await native(preferences.messages)).reason, 'delivery-suppressed', 'native DND');
    await dnd.selectOption('0');
    await inbox.evaluate(() => Doke.notificationDelivery.muteScope('native-muted'));
    assert.equal((await native({ ...preferences.messages, scopeKey: 'native-muted' })).reason, 'delivery-suppressed', 'native origin');
    await context.close();
    console.log('Notification preferences: settings, Home, digest, foreground audio and browser bridge passed.');
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
