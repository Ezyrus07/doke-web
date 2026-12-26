'use strict';
// Runs every scripts/test-* file and fails only on changes against known-test-failures.txt.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const root = path.resolve(__dirname, '..');
const knownFile = path.join(__dirname, 'known-test-failures.txt');
const known = new Set(fs.readFileSync(knownFile, 'utf8').split(/\r?\n/).filter((line) => line && !line.startsWith('#')));
const tests = fs.readdirSync(__dirname).filter((name) => /^test-.*\.m?js$/.test(name)).sort();
const failed = new Set();

const run = (name) => new Promise((done) => {
  const child = spawn(process.execPath, [path.join(__dirname, name)], { cwd: root, stdio: 'ignore', timeout: 100000 });
  child.on('close', (code) => { if (code !== 0) failed.add(name); done(); });
});

(async () => {
  const queue = [...tests];
  await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await run(queue.shift()); }));
  const broken = [...failed].filter((name) => !known.has(name)).sort();
  const fixed = [...known].filter((name) => !failed.has(name)).sort();
  console.log(`${tests.length} testes, ${failed.size} falhas, ${broken.length} novas.`);
  broken.forEach((name) => console.log(`NOVA FALHA  ${name}`));
  fixed.forEach((name) => console.log(`voltou a passar, tire da lista  ${name}`));
  process.exitCode = broken.length ? 1 : 0;
})();
