'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const ownerId = 'professional-owner';
const selectors = ['followers', 'following', 'jobs'].map((name) => '[data-professional-' + name + ']');

async function loadCard({ allowed = true, error = null, counts = { followers: 5, following: 0 }, jobs = 3 } = {}) {
  const fields = new Map(selectors.map((selector) => [selector, { textContent: '—' }]));
  const boundary = { dataset: {}, addEventListener() {} };
  const calls = [];
  const owner = { id: ownerId };
  const sandbox = {
    console: { warn() {}, error() {} },
    document: {
      querySelector: (selector) => selector === '[data-state-boundary="perfil-profissional"]' ? boundary : fields.get(selector),
      querySelectorAll: () => [],
      getElementById: () => null
    },
    Doke: {
      session: { getCurrentUser: () => owner },
      services: { professionalAccess: { guardPage: async () => ({ allowed }) } },
      repositories: { professionalProfiles: { getByUserId: async () => ({ stats: { completedOrders: jobs } }) } },
      profileExperienceCore: { createSurface: (options) => ({ init: () => options.load(ownerId) }) }
    },
    DokeSupabase: { getClient: () => ({
      rpc: async (name, args) => {
        calls.push([name, args.p_user]);
        return { data: counts, error };
      }
    }) }
  };
  sandbox.window = sandbox;
  const context = vm.createContext(sandbox);
  const page = fs.readFileSync(path.join(root, 'perfil-profissional.html'), 'utf8');
  const repository = 'assets/js/repositories/follows-repository.js';
  const experience = 'assets/js/pages/professional-profile-experience.js';
  assert.ok(page.includes(repository) && page.indexOf(repository) < page.indexOf(experience));
  for (const source of [repository, experience]) {
    vm.runInContext(fs.readFileSync(path.join(root, source), 'utf8'), context, { filename: source });
  }
  await sandbox.DokeInitProfessionalProfile();
  return { values: selectors.map((selector) => String(fields.get(selector).textContent)), calls };
}

async function main() {
  assert.deepEqual(await loadCard(), {
    values: ['5', '0', '3'], calls: [['follow_counts', ownerId]]
  });
  assert.deepEqual((await loadCard({ error: new Error('RPC unavailable'), jobs: 0 })).values, ['—', '—', '0']);
  assert.deepEqual(await loadCard({ allowed: false }), { values: ['—', '—', '—'], calls: [] });
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
