const { test, expect } = require('@playwright/test');

const accountId = 'd8819b70-3ba4-4f60-96be-768aa80031b1';
const communityId = 'console-regression-room';

async function prepareLocalAccount(page, role) {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.origin === 'http://127.0.0.1:5500' ? route.continue() : route.abort('blockedbyclient');
  });
  await page.addInitScript(({ accountId, communityId, role }) => {
    const user = { id: accountId, role, type: role, name: 'Conta de teste', accountStatus: 'active' };
    localStorage.setItem('doke.dataProvider', 'mock');
    localStorage.setItem('doke.auth.session.v1', JSON.stringify({
      provider: 'mock', user, sessionStatus: 'active', accountStatus: 'active'
    }));
    localStorage.setItem('doke.address-owner.v1', accountId);
    localStorage.setItem('doke.defaultServiceLocation', JSON.stringify({
      titulo: 'Casa', rua: 'Rua Teste', numero: '10', bairro: 'Centro', cidade: 'Salvador', uf: 'BA'
    }));
    localStorage.setItem('doke.communities.local.v1', JSON.stringify([{
      id: communityId, title: 'Sala de teste', ownerId: accountId, visibility: 'private', status: 'active',
      members: [{ ...user, role: 'owner' }], channels: [{ id: 'geral', name: 'Geral', type: 'text' }]
    }]));
  }, { accountId, communityId, role });
}

test('room shows the empty invite state and can add a conversation contact', async ({ page }) => {
  await prepareLocalAccount(page, 'client');
  const errors = [];
  page.on('pageerror', (error) => {
    if (error.stack.includes('getConversationMemberCandidates')) errors.push(error.message);
  });
  await page.goto('/comunidade-interna.html?community=' + communityId);
  await expect(page.locator('[data-community-room]')).toHaveAttribute('data-community-access-state', 'allowed');
  await page.locator('[data-community-more-toggle]').click();
  await page.locator('[data-community-panel-open="members"]').click();

  const toggle = page.locator('[data-community-member-add-toggle]');
  const candidates = page.locator('[data-community-member-candidates]');
  await toggle.click();
  expect(errors).toEqual([]);
  await expect(candidates).toContainText('Nenhum contato disponível');
  await expect(candidates.locator('[data-community-member-add]')).toHaveCount(0);

  await toggle.click();
  await page.evaluate(() => {
    localStorage.setItem('doke.conversations.local.v1', JSON.stringify([{
      id: 'console-regression-chat', peerId: 'console-regression-contact', peerName: 'Contato de teste'
    }]));
  });
  await toggle.click();
  await candidates.locator('[data-community-member-add="console-regression-contact"]').click();
  await expect(page.locator('[data-community-member-list]')).toContainText('Contato de teste');
  await expect(candidates.locator('[data-community-member-add="console-regression-contact"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('professional session digest waits for the delivery policy and respects muted messages', async ({ page }) => {
  await prepareLocalAccount(page, 'professional');
  const errors = [];
  page.on('pageerror', (error) => {
    if (error.stack.includes('getSessionDigestCounts')) errors.push(error.message);
  });
  await page.goto('/inicio.html');
  await page.evaluate((id) => {
    localStorage.setItem('doke.orders.local.v1', '[]');
    localStorage.setItem('doke.notifications.local.v1', JSON.stringify([{
      id: 'console-regression-notification', userId: id, type: 'message_received', category: 'messages'
    }]));
    document.dispatchEvent(new CustomEvent('doke:auth-surface-ready'));
  }, accountId);

  const digest = page.locator('[data-operational-event-toast]').filter({ hasText: 'Você tem atualizações pendentes' });
  await expect.poll(async () => errors[0] || (await digest.count() ? 'toast' : '')).toBe('toast');
  await expect(digest).toContainText('1 mensagem');
  const mutedDigest = await page.evaluate(async () => {
    Doke.notificationDelivery.setPreferences({ messages: false });
    sessionStorage.removeItem('doke.operational.session-digest.v1');
    return Doke.operationalEventToast.showSessionDigest();
  });
  expect(mutedDigest).toBeNull();
  expect(errors).toEqual([]);
});
