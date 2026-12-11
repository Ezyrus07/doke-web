#!/usr/bin/env node
'use strict';

// Release de staging do runtime de API. O runtime só atende quando
// DOKE_STAGING_RELEASE_SHA é igual ao commit publicado, então todo push na
// branch de staging precisa deste passo. A trava continua no runtime; este
// comando apenas declara o release novo, reimplanta e confere.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const TEAM = 'doke1';
const PROJECT = 'kontrat-staging-api-runtime';
const BRANCH = 'codex/kontrat-integration-001-experimental-local';
const RUNTIME_ALIAS = 'kontrat-staging-api-runtime-git-codex-kontrat-inte-98c5d1-doke1.vercel.app';
const GATEWAY = 'https://doke-web-git-codex-kontrat-integration-001-experim-05cf6f-doke1.vercel.app/api/staging-gateway';
const LOCAL_ORIGIN = 'http://127.0.0.1:5501';
const SHA_KEY = 'DOKE_STAGING_RELEASE_SHA';
const ID_KEY = 'DOKE_STAGING_RELEASE_ID';
const ROLLBACK_KEY = 'DOKE_STAGING_ROLLBACK_RELEASE_ID';
// A ordem importa: o ID atual vira rollback antes de ser substituído.
const KEYS = [SHA_KEY, ROLLBACK_KEY, ID_KEY];

function findVercelCli() {
  if (process.env.DOKE_VERCEL_CLI) return process.env.DOKE_VERCEL_CLI;
  const cacheRoot = process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'npm-cache', '_npx')
    : path.join(os.homedir(), '.npm', '_npx');
  const found = (fs.existsSync(cacheRoot) ? fs.readdirSync(cacheRoot) : [])
    .map((entry) => path.join(cacheRoot, entry, 'node_modules', 'vercel', 'dist', 'vc.js'))
    .filter((file) => fs.existsSync(file))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (!found.length) {
    throw new Error('Vercel CLI não encontrada. Rode "npx vercel login" uma vez, ou defina DOKE_VERCEL_CLI com o caminho de vc.js.');
  }
  return found[0];
}

function createVercelClient() {
  const cli = findVercelCli();

  function run(args, { input, timeout = 120000 } = {}) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      encoding: 'utf8', input: input || '', timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024
    });
    if (result.error || result.status !== 0) {
      const detail = String(result.stderr || result.error && result.error.message || '').trim().slice(-600);
      throw new Error('Falha em "vercel ' + args[0] + '": ' + detail);
    }
    return result.stdout;
  }

  function api(endpoint, { method = 'GET', body } = {}) {
    const args = ['api', endpoint];
    if (method !== 'GET') args.push('-X', method, '--input', '-');
    const payload = JSON.parse(run(args, { input: body ? JSON.stringify(body) : '' }));
    if (payload && payload.error) throw new Error('Vercel API: ' + (payload.error.message || payload.error.code));
    return payload;
  }

  return {
    getDeployment() {
      return api('/v13/deployments/' + RUNTIME_ALIAS + '?slug=' + TEAM);
    },
    listEnv() {
      return api('/v10/projects/' + PROJECT + '/env?slug=' + TEAM + '&gitBranch=' + BRANCH).envs || [];
    },
    setEnv(id, value) {
      api('/v9/projects/' + PROJECT + '/env/' + id + '?slug=' + TEAM, { method: 'PATCH', body: { value } });
    },
    redeploy(deploymentId) {
      run(['redeploy', deploymentId, '--scope', TEAM], { timeout: 600000 });
    },
    // Leitura de /orders com token inválido, pelo mesmo caminho do app local.
    // Não lê dados nem grava: 401 prova que o runtime está atendendo.
    probe() {
      const output = run(['curl', GATEWAY + '?path=%2Forders', '--', '--silent', '--show-error', '--max-time', '40',
        '--header', 'Origin: ' + LOCAL_ORIGIN, '--header', 'Authorization: Bearer release-check-invalid-token',
        '--write-out', '\nRELEASE_HTTP=%{http_code}']);
      const match = output.match(/\nRELEASE_HTTP=(\d{3})\s*$/);
      if (!match) throw new Error('A verificação não devolveu um status HTTP.');
      let code = '';
      try { code = JSON.parse(output.slice(output.indexOf('{'), match.index)).error.code || ''; } catch { code = ''; }
      return { status: Number(match[1]), code };
    }
  };
}

function readPublishedSha() {
  const result = spawnSync('git', ['ls-remote', 'origin', 'refs/heads/' + BRANCH], { encoding: 'utf8', timeout: 120000 });
  const sha = String(result.stdout || '').split(/\s+/)[0];
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Não foi possível ler o commit publicado da branch ' + BRANCH + '.');
  return sha;
}

function readReleaseVariables(envs) {
  return KEYS.reduce((found, key) => {
    const matches = envs.filter((item) => item.key === key && item.gitBranch === BRANCH
      && [].concat(item.target).includes('preview') && !([].concat(item.target).includes('production')));
    if (matches.length !== 1 || matches[0].type !== 'plain') {
      throw new Error('Esperava exatamente uma variável "plain" ' + key + ' no preview da branch ' + BRANCH + '.');
    }
    found[key] = { id: matches[0].id, value: String(matches[0].value || '') };
    return found;
  }, {});
}

function planRelease(sha, current) {
  const releaseId = 'ord-a08-kontrat-integration-' + sha.slice(0, 8);
  return {
    [SHA_KEY]: sha,
    [ID_KEY]: releaseId,
    [ROLLBACK_KEY]: current[ID_KEY].value === releaseId ? current[ROLLBACK_KEY].value : current[ID_KEY].value
  };
}

const isServing = (result) => result.status === 401 && result.code === 'DOKE_UNAUTHORIZED';
const describe = (result) => result.status + (result.code ? ' ' + result.code : '');

async function release({ vercel, publishedSha, dryRun = false, log = console.log, sleep, deployAttempts = 30, probeAttempts = 6 }) {
  const wait = sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const sha = publishedSha;
  log('Commit publicado em ' + BRANCH + ': ' + sha);

  let deployment;
  for (let attempt = 1; ; attempt += 1) {
    deployment = vercel.getDeployment();
    const deployedSha = deployment.meta && deployment.meta.githubCommitSha;
    if (deployedSha === sha && deployment.readyState === 'READY') break;
    if (deployedSha === sha && deployment.readyState === 'ERROR') throw new Error('O deploy do commit publicado falhou na Vercel.');
    if (attempt >= deployAttempts) throw new Error('O runtime ainda não publicou o commit ' + sha.slice(0, 8) + ' (atual: ' + String(deployedSha).slice(0, 8) + ').');
    log('Aguardando o deploy do commit publicado (' + attempt + '/' + deployAttempts + ')...');
    await wait(10000);
  }

  const current = readReleaseVariables(vercel.listEnv());
  const next = planRelease(sha, current);
  const changes = KEYS.filter((key) => current[key].value !== next[key]);
  const before = vercel.probe();
  log('Verificação antes: ' + describe(before));
  changes.forEach((key) => log('  ' + key + ': ' + current[key].value + ' -> ' + next[key]));

  if (!changes.length && isServing(before)) {
    log('Release já declarado e atendendo. Nada a fazer.');
    return { changed: false };
  }
  if (dryRun) {
    log('Simulação: nada foi alterado.');
    return { changed: false, dryRun: true, changes };
  }

  const applied = [];
  try {
    changes.forEach((key) => {
      vercel.setEnv(current[key].id, next[key]);
      applied.push(key);
    });
    log('Reimplantando o runtime...');
    vercel.redeploy(deployment.id);
  } catch (error) {
    applied.forEach((key) => vercel.setEnv(current[key].id, current[key].value));
    if (applied.length) log('Variáveis restauradas após a falha.');
    throw error;
  }

  let after;
  for (let attempt = 1; attempt <= probeAttempts; attempt += 1) {
    after = vercel.probe();
    if (isServing(after)) {
      log('Verificação depois: ' + describe(after) + '. Release concluído.');
      return { changed: true, before, after };
    }
    if (attempt < probeAttempts) await wait(5000);
  }
  KEYS.forEach((key) => log('  valor anterior de ' + key + ': ' + current[key].value));
  throw new Error('Verificação falhou: esperado 401 DOKE_UNAUTHORIZED, recebido ' + describe(after) + '.');
}

module.exports = { release, planRelease, readReleaseVariables, createVercelClient };

if (require.main === module) {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => arg !== '--dry-run');
  if (unknown.length) {
    console.error('Uso: npm run release:staging-runtime [-- --dry-run]');
    process.exit(2);
  }
  Promise.resolve()
    .then(() => release({ vercel: createVercelClient(), publishedSha: readPublishedSha(), dryRun: args.includes('--dry-run') }))
    .catch((error) => {
      console.error(error.message);
      process.exit(1);
    });
}
