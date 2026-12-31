'use strict';
// O esqueleto dos três perfis ocupa o mesmo lugar que a tela carregada, no celular e no computador.
// Páginas reais com serviços de exemplo; nada sai deste computador.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const id = (n) => `aaaaaaa${n}-1111-4111-8111-111111111111`;
const CLIENT = id(1), PRO = id(2);
const tables = {
  users: [{ id: PRO, name: 'Pessoa A', role: 'professional', status: 'active', account_status: 'active' }, { id: CLIENT, name: 'Ana Souza', role: 'client', status: 'active', account_status: 'active' }],
  user_profiles: [{ user_id: CLIENT, username: 'ana', display_name: 'Ana Souza' }, { user_id: PRO, username: 'pessoaa', display_name: 'Pessoa A', bio: 'Apresentação', city: 'Santos', state: 'SP' }],
  public_profile_role_projection: [{ user_id: CLIENT, role: 'client' }, { user_id: PRO, role: 'professional' }],
  public_professional_profile_projection: [{ user_id: PRO, status: 'active', setup_status: 'active', verification_status: 'verified', short_bio: 'Apresentação', completed_orders_count: 3, reviews_count: 4, average_rating: 4.8, created_at: '2026-07-10T12:00:00Z' }],
  professional_profiles: [{ id: PRO, user_id: PRO, status: 'active', setup_status: 'active', verification_status: 'verified' }],
  services: [{ id: id(5), external_id: id(5), professional_id: PRO, provider_id: PRO, title: 'Pintura de casas', status: 'active', category: 'Pintura', metadata: {}, created_at: '2026-12-01T12:00:00Z' }]
};

const fake = ({ me, tables, slow }) => {
  localStorage.setItem('doke.auth.session.v1', JSON.stringify({ user: me, provider: 'supabase', token: 'x', expiresAt: Date.now() + 9e9 }));
  const user = { id: me.id, email: 'x@exemplo.test', app_metadata: { role: me.role }, user_metadata: { name: me.name }, created_at: '2026-01-01' };
  const session = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, user };
  const query = (name, fixed) => {
    let rows = (tables[name] || []).slice(); let one = false;
    const proxy = new Proxy({}, { get: (_t, key) => {
      if (key === 'then') return (ok, no) => new Promise((done) => setTimeout(done, slow)).then(() => ({ data: fixed || (one ? rows[0] || null : JSON.parse(JSON.stringify(rows))), error: null, count: rows.length })).then(ok, no);
      return (column, value) => {
        if (key === 'eq' && rows.length && column in rows[0]) rows = rows.filter((row) => String(row[column]) === String(value));
        if (key === 'in' && rows.length && column in rows[0]) rows = rows.filter((row) => value.includes(row[column]));
        if (key === 'single' || key === 'maybeSingle') one = true;
        return proxy;
      };
    } });
    return proxy;
  };
  const channel = { on: () => channel, subscribe: () => channel, unsubscribe() {}, track() {}, send() {} };
  window.supabase = { createClient: () => ({
    auth: { getSession: async () => ({ data: { session }, error: null }), getUser: async () => ({ data: { user }, error: null }), refreshSession: async () => ({ data: { session, user }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    from: (name) => query(name), rpc: (name) => query('_', name === 'follow_counts' ? { followers: 12, following: 3 } : null),
    channel: () => channel, removeChannel() {}, functions: { invoke: async () => ({ data: null, error: null }) },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) }
  }) };
};

const client = { id: CLIENT, name: 'Ana Souza', role: 'client' };
// parte: [esqueleto, tela carregada, folga na altura]
const hero = ['.profile-skel-geom-profile-hero', '.profile-hero', 8];
// Nome, nome completo, nota e números: cada linha no lugar em que vai aparecer.
const lines = {
  nome: ['.profile-skel-geom-profile-heading .profile-loading-heading-title', '.profile-heading h1', 8],
  dados: ['.profile-skel-geom-profile-heading__meta', '.profile-heading__meta', 8],
  confianca: ['.profile-skel-geom-profile-heading .kontrat-trust-line', '.profile-heading [data-trust-line]', 8],
  numeros: ['.profile-skel-geom-profile-reputation', '.profile-reputation', 8],
  abas: ['.profile-skel-geom-profile-tabs', '.profile-tabs', 8]
};
const profiles = [
  ['perfil-profissional.html', { id: PRO, name: 'Pessoa A', role: 'professional' }, { topo: hero, ...lines, barra: ['.profile-skel-geom-profile-owner-section-tools', '.profile-service-management', 12], conteudo: ['.profile-loading-content', '.profile-area__rail--ads', 32] }],
  ['meu-perfil.html', client, { topo: hero, barra: ['.profile-skel-geom-profile-owner-section-tools', '.profile-owner-section-tools', 12], conteudo: ['.profile-loading-content', '.profile-info-grid', 32] }],
  ['perfil.html?id=' + PRO, client, { topo: hero, ...lines, barra: ['.profile-skel-geom-profile-owner-section-tools', 'p.profile-owner-section-tools', 12], conteudo: ['.profile-loading-content', '.profile-area__rail--ads', 32] }]
];

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]).slice(1) || 'inicio.html');
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const failures = [];
  const measure = async (url, me, size, selectors, slow) => {
    const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, locale: 'pt-BR' });
    await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await context.addInitScript(fake, { me, tables, slow });
    const page = await context.newPage();
    await page.goto(base + '/' + url);
    for (const selector of selectors) await page.locator(selector + ':visible').first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(1500);
    const boxes = [];
    for (const selector of selectors) boxes.push(await page.locator(selector + ':visible').first().boundingBox());
    // Os números do perfil são texto solto, sem caixa atrás.
    const boxed = await page.locator('.profile-reputation__item:visible, .profile-skel-geom-profile-reputation__item:visible')
      .evaluateAll((nodes) => nodes.filter((node) => getComputedStyle(node).backgroundColor !== 'rgba(0, 0, 0, 0)').length);
    if (boxed) failures.push(`${url.split('?')[0]} ${size[0]}: ${boxed} número(s) do perfil com caixa atrás`);
    await context.close();
    return boxes;
  };
  for (const [file, name] of [['perfil.html', 'profile-hydration-skeleton'], ['perfil-profissional.html', 'professional-profile-hydration-skeleton']]) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    const names = (re) => [...html.matchAll(re)].map((match) => match[1].trim()).sort();
    const real = names(/<a[^>]*class="profile-tabs__item[^"]*"[^>]*>([^<]+)<\/a\s*>/g);
    const skeleton = names(/profile-skel-geom-profile-tabs__item[^"]*"[^>]*>([^<]+)<span/g);
    if (JSON.stringify(real) !== JSON.stringify(skeleton)) failures.push(`${file}: abas do esqueleto ${skeleton.length}, da tela ${real.length}`);
  }
  try {
    for (const [url, me, parts] of profiles) {
      for (const size of [[390, 844], [768, 1024], [1280, 900]]) {
        const names = Object.keys(parts);
        const skeleton = await measure(url, me, size, names.map((name) => parts[name][0]), 600000);
        const loaded = await measure(url, me, size, names.map((name) => parts[name][1]), 0);
        names.forEach((name, index) => {
          const slack = parts[name][2];
          const height = Math.round(skeleton[index].height - loaded[index].height);
          const top = Math.round(skeleton[index].y - loaded[index].y);
          if (Math.abs(height) > slack || Math.abs(top) > 12) failures.push(`${url.split('?')[0]} ${size[0]} ${name}: altura ${height}px, posição ${top}px`);
        });
      }
    }
    assert.deepEqual(failures, []);
    console.log('PASS esqueleto dos perfis no mesmo lugar da tela carregada');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
