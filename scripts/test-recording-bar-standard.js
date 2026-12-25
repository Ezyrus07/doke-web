#!/usr/bin/env node
'use strict';
// A barra de "Gravando áudio" é uma só: o que o Mensagens mostra é o que a comunidade mostra.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
const look = (element) => {
  const style = getComputedStyle(element);
  return { fundo: style.backgroundColor, canto: style.borderTopLeftRadius, margem: style.paddingLeft, letra: style.fontSize };
};

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  try {
    for (const width of [390, 1280]) {
      const found = {};
      for (const [file, selector] of [['mensagens.html', '[data-messages-audio-time]'], ['comunidade.html', '[data-community-post-audio-time]']]) {
        const page = await browser.newPage({ viewport: { width, height: 844 }, javaScriptEnabled: false });
        await page.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.abort());
        await page.goto(base + file);
        found[file] = await page.locator(selector).evaluate(look);
        await page.close();
      }
      assert.deepStrictEqual(found['mensagens.html'], found['comunidade.html'], 'tempo da gravação igual em ' + width + 'px');
    }
    console.log('PASS recording bar standard');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
