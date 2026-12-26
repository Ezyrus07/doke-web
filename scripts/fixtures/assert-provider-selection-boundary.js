'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');

module.exports = function assertProviderSelectionBoundary() {
  for (const file of ['railway.json', 'railway.toml', 'render.yaml', 'fly.toml']) {
    assert.ok(!fs.existsSync(file), `Provider manifest must remain absent: ${file}`);
  }
  if (fs.existsSync('vercel.json')) {
    assert.deepEqual(JSON.parse(fs.readFileSync('vercel.json', 'utf8')), {
      buildCommand: 'npm run build:static-css',
      outputDirectory: '.'
    }, 'Only the existing static frontend build is allowed before a backend provider is selected.');
  }
};
