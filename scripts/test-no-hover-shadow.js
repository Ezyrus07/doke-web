#!/usr/bin/env node
'use strict';

// Padrão visual: passar o mouse não cria nem muda sombra. Vale para as folhas que as páginas carregam.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.resolve(__dirname, '..');
process.chdir(root);
const seen = new Set();
const load = (file) => {
  const name = path.normalize(file);
  if (seen.has(name) || !fs.existsSync(name)) return;
  seen.add(name);
  const css = fs.readFileSync(name, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const match of css.matchAll(/@import\s+url\(["']?([^"')?]+)/g)) load(path.join(path.dirname(name), match[1]));
};
for (const page of fs.readdirSync('.').concat(fs.readdirSync('auth').map((item) => `auth/${item}`)).filter((item) => item.endsWith('.html'))) {
  for (const match of fs.readFileSync(page, 'utf8').matchAll(/<link[^>]+href="([^"?]+\.css)/g)) load(path.join(path.dirname(page), match[1]));
}

const found = [];
for (const file of seen) {
  const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selector, body] of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    if (!selector.includes(':hover') || /:focus/.test(selector)) continue;
    const shadow = body.match(/(?:^|;)\s*(box-shadow|filter)\s*:\s*([^;]+)/);
    if (!shadow || /^(none|var\(--doke-surface-border)/.test(shadow[2].trim())) continue;
    if (shadow[1] === 'filter' && !shadow[2].includes('drop-shadow')) continue;
    found.push(`${file}: ${selector.trim().slice(0, 90)}`);
  }
}

assert.strictEqual(found.length, 0, `sombra ao passar o mouse:\n${found.join('\n')}`);
console.log(`ok: ${seen.size} folhas sem sombra ao passar o mouse`);
