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

// Os que abrem navegador pesam na memória; os outros só leem arquivos e podem ir mais de uma vez.
const heavy = (name) => /playwright|spawn|execFile/.test(fs.readFileSync(path.join(__dirname, name), 'utf8'));
const run = (name) => new Promise((done) => {
  const child = spawn(process.execPath, [path.join(__dirname, name)], { cwd: root, stdio: 'ignore', timeout: 100000 });
  child.on('close', (code) => { if (code !== 0) failed.add(name); done(); });
});

(async () => {
  const lanes = (names, size) => Promise.all(Array.from({ length: size }, async () => { while (names.length) await run(names.shift()); }));
  await lanes(tests.filter((name) => !heavy(name)), 8);
  await lanes(tests.filter(heavy), 4);
  // Com o computador cheio, um teste pode estourar o tempo: quem falhou de novo tem a segunda chance sozinho, e isso é dito.
  const alone = [];
  for (const name of [...failed].filter((item) => !known.has(item)).sort()) {
    failed.delete(name);
    await run(name);
    if (!failed.has(name)) alone.push(name);
  }
  const broken = [...failed].filter((name) => !known.has(name)).sort();
  const fixed = [...known].filter((name) => !failed.has(name)).sort();
  console.log(`${tests.length} testes, ${failed.size} falhas, ${broken.length} novas.`);
  broken.forEach((name) => console.log(`NOVA FALHA  ${name}`));
  alone.forEach((name) => console.log(`só passou sozinho  ${name}`));
  fixed.forEach((name) => console.log(`voltou a passar, tire da lista  ${name}`));
  process.exitCode = broken.length ? 1 : 0;
})();
