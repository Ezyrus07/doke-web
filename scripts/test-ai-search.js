'use strict';
// Busca que entende a frase: serviço, bairro e dia viram filtros. Sucesso, erro e visitante.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const vm = require('vm');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const create = ({ user = null, reply = null, address = { uf: 'BA', cidade: 'Salvador' } } = {}) => {
  const told = [];
  const window = {
    localStorage: { getItem: () => (address ? JSON.stringify(address) : null) },
    DokeSearchData: {
      problemCategory: (text) => (/torneira/.test(text) ? 'Encanador' : ''),
      loadCities: async () => ['Salvador', 'Feira de Santana'],
      loadNeighborhoods: async () => ['Pituba', 'Barra', 'Brotas']
    },
    DokeSupabase: { getClient: () => ({
      auth: { getSession: async () => ({ data: { session: user ? { user: { id: user } } : null } }) },
      functions: { invoke: async (name, { body }) => {
        told.push(body);
        return reply ? { data: reply, error: null } : { data: null, error: new Error('fora do ar') };
      } }
    }) }
  };
  const context = { window, console: { warn() {} }, setTimeout, clearTimeout, URLSearchParams, location: { search: '', pathname: '/resultados.html' } };
  vm.createContext(context);
  vm.runInContext(read('assets/js/pages/search/ai-search.js'), context);
  return { ai: window.KontratAI, told };
};
const plain = (value) => (value ? JSON.parse(JSON.stringify(value)) : value);

(async () => {
  let { ai, told } = create();
  assert.deepStrictEqual(plain(await ai.interpret('quero um pintor na Pituba hoje')),
    { query: 'Pintura', neighborhood: 'Pituba', city: 'Salvador', state: 'BA', availableToday: true });
  assert.deepStrictEqual(plain(await ai.interpret('encanador em feira de santana')),
    { query: 'Encanador', neighborhood: '', city: 'Feira de Santana', state: 'BA', availableToday: false });
  assert.strictEqual((await ai.interpret('preciso de um eletricista no bairro Cabula')).neighborhood, 'cabula', 'bairro dito com todas as letras vale mesmo fora da lista');
  // Sem pista de lugar, dia ou pedido, a busca fica como foi escrita.
  assert.strictEqual(await ai.interpret('pintura na sala'), null);
  assert.strictEqual(await ai.interpret('João Pinturas'), null);
  assert.strictEqual(told.length, 0, 'visitante não gasta IA');

  ({ ai, told } = create({ user: 'u1', reply: { kind: 'search', service: 'Encanador', neighborhood: 'Itaigara', city: '', availableToday: false } }));
  const found = await ai.interpret('a pia da cozinha não para de pingar no itaigara');
  assert.strictEqual(found.query, 'Encanador');
  assert.strictEqual(found.neighborhood, 'Itaigara');
  assert.deepStrictEqual(plain(told[0]), { mode: 'search', text: 'a pia da cozinha não para de pingar no itaigara' });
  await ai.interpret('pintor');
  assert.strictEqual(told.length, 1, 'uma palavra não gasta IA');

  ({ ai } = create({ user: 'u1' }));
  assert.strictEqual((await ai.interpret('quero um pintor na Pituba')).neighborhood, 'Pituba', 'IA fora do ar: entende pelas palavras');

  // Na página de resultados a frase vira filtros no endereço.
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
    response.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
    return fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
    await page.goto(`${origin}/resultados.html?q=${encodeURIComponent('quero um pintor no bairro Pituba hoje')}`);
    await page.waitForFunction(() => new URLSearchParams(location.search).get('neighborhood'), null, { timeout: 20000 });
    const params = await page.evaluate(() => Object.fromEntries(new URLSearchParams(location.search)));
    assert.strictEqual(params.q, 'Pintura');
    assert.strictEqual(params.neighborhood, 'pituba');
    assert.strictEqual(params.availableToday, '1');
    await page.waitForTimeout(1500);
    assert.strictEqual(await page.evaluate(() => new URLSearchParams(location.search).get('neighborhood')), 'pituba', 'o filtro continua depois de carregar');
    console.log('ai search: ok');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections?.();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
