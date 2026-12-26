'use strict';
// "Como podemos ajudar?": atalhos de conversa, envio com sucesso, erro do servidor e conta sem permissão.
const fs = require('fs'), path = require('path'), assert = require('node:assert/strict');
const { chromium } = require('playwright');
const source = fs.readFileSync(path.join(__dirname, '..', 'assets/js/components/issue-report-dialog.js'), 'utf8');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent('<!doctype html><body></body>');
  await page.addScriptTag({ content: source });
  const open = (role, failure) => page.evaluate(([role, failure]) => {
    window.log = [];
    window.result = undefined;
    window.DokeIssueReportDialog.request({
      role, beforeCompletion: true, submitLabel: 'Pedir ajuda',
      paths: { talk: () => window.log.push('talk'), adjust: () => window.log.push('adjust') },
      onSubmit: async (report) => {
        if (failure) throw new Error(failure);
        window.log.push('sent:' + report.reasonCode);
      }
    }).then((value) => { window.result = value; });
  }, [role, failure]);
  const fill = async (reason) => {
    await page.click('[data-issue-report-path="help"]');
    await page.selectOption('[data-issue-report-reason]', reason);
    await page.fill('[data-issue-report-input]', 'Descrição do que aconteceu.');
    await page.click('[data-issue-report-submit]');
  };
  const log = () => page.evaluate(() => window.log);

  await open('client');
  assert.equal(await page.isVisible('[data-issue-report-submit]'), false);
  await page.click('[data-issue-report-path="adjust"]');
  assert.deepEqual(await log(), ['adjust']);
  assert.equal(await page.locator('dialog').count(), 0);

  await open('professional');
  assert.equal(await page.locator('[data-issue-report-path="adjust"]').count(), 0);
  await fill('client_not_confirming');
  assert.deepEqual(await log(), ['sent:client_not_confirming']);
  assert.equal(await page.locator('dialog').count(), 0);

  await open('client', 'Você não tem permissão para este pedido.');
  await fill('other');
  assert.match(await page.textContent('#issue-report-error'), /não tem permissão/);
  assert.equal(await page.locator('dialog').count(), 1);
  assert.equal(await page.isEnabled('[data-issue-report-submit]'), true);

  await browser.close();
  console.log('PASS issue help paths');
})().catch((error) => { console.error(error); process.exit(1); });
