'use strict';
// Comentários: responder (um nível só) e curtir. Sem a migração nova, o painel continua como antes.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><body><aside id="p"></aside></body>');
    await page.addScriptTag({ content: read('assets/js/components/comment-panel.js') });
    await page.evaluate(() => {
      const at = new Date().toISOString();
      const row = (id, parent, name, body) => ({ id, parent_id: parent, author_id: name, body, created_at: at, author: { name }, likes: 2, liked: false });
      window.log = [];
      window.rows = [row('c1', null, '@ana', 'Ficou ótimo'), row('r1', 'c1', '@dono', 'Obrigado'), row('c2', null, '@bia', 'Quanto custa?')];
      window.DokeCommentPanel.mount(document.getElementById('p'), { viewerId: 'eu', ownerId: 'dono',
        load: async () => ({ total: window.rows.length, comments: window.rows }),
        add: async (text, parent) => { window.log.push(['add', text, parent || null]); },
        like: async (id, liked) => { window.log.push(['like', id, liked]); },
        remove: async () => {} });
    });
    const threads = page.locator('.doke-comment-panel__thread');
    await threads.first().waitFor();
    assert.strictEqual(await threads.count(), 2);
    assert.strictEqual(await threads.first().locator('.doke-comment-panel__replies .doke-comment-panel__item').count(), 1, 'a resposta fica embaixo do comentário');

    const like = threads.first().locator('.doke-comment-panel__like').first();
    await like.click();
    assert.strictEqual(await like.getAttribute('aria-pressed'), 'true');
    assert.strictEqual((await like.textContent()).trim(), '3');

    // Responder uma resposta continua no mesmo comentário: sem escada.
    await threads.first().locator('.doke-comment-panel__replies').getByRole('button', { name: 'Responder' }).click();
    await page.getByText('Respondendo a @dono').waitFor();
    await page.locator('textarea').fill('De nada');
    await page.getByRole('button', { name: 'Publicar comentário' }).click();
    await page.waitForFunction(() => window.log.length === 2);
    assert.deepStrictEqual(await page.evaluate(() => window.log), [['like', 'c1', true], ['add', 'De nada', 'c1']]);
    assert.strictEqual(await page.locator('.doke-comment-panel__replying').isHidden(), true);

    // Banco sem a novidade: nem responder nem curtir aparecem.
    await page.evaluate(() => {
      window.DokeCommentPanel.mount(document.getElementById('p'), { viewerId: 'eu', ownerId: 'dono',
        load: async () => ({ total: 1, comments: [{ id: 'c1', author_id: 'x', body: 'Oi', created_at: new Date().toISOString(), author: {} }] }) });
    });
    await page.getByText('Oi', { exact: true }).waitFor();
    assert.strictEqual(await page.getByRole('button', { name: 'Responder' }).count(), 0);
    assert.strictEqual(await page.locator('.doke-comment-panel__like').count(), 0);

    const sql = read('supabase/migrations/20261230300000_comment_replies_likes.sql');
    assert.ok(/enable row level security/.test(sql) && /grant insert \(parent_id\)/.test(sql) && /DOKE_COMMENT_PARENT_INVALID/.test(sql));
    console.log('Comment replies: PASS');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error.message.split('\n').slice(0, 3).join(' ')); process.exit(1); });
