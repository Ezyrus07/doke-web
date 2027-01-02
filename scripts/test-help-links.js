// Os links de ajuda levam à resposta certa, já aberta; endereço desconhecido não quebra a página.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const help = read('ajuda.html');
const pages = fs.readdirSync(root).filter((file) => file.endsWith('.html'));
for (const page of pages) {
  const html = read(page);
  for (const [, id] of html.matchAll(/href="ajuda\.html#([\w-]+)"/g)) assert.ok(help.includes(`id="${id}"`), `${page}: #${id} existe na Ajuda`);
  if (/footer__link/.test(html)) {
    assert.match(html, /href="ajuda\.html#suporte">Fale conosco/, page);
    assert.match(html, /href="ajuda\.html#seguranca">Segurança/, page);
  }
}
assert.match(read('mensagens.html'), /href="ajuda\.html#boa-proposta"/);
assert.match(read('anunciar-servico.html'), /href="ajuda\.html#mostrar-trabalho"/);

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    const body = help.replace(/<script[\s\S]*?<\/script>|<link[^>]*>/g, '').replace(/data-auth-guard="pending"/g, '');
    await page.route('**/*', (route) => route.request().isNavigationRequest()
      ? route.fulfill({ contentType: 'text/html; charset=utf-8', body }) : route.abort());
    const open = async (hash) => {
      await page.goto('about:blank');
      await page.goto('http://kontrat.test/ajuda.html' + hash);
      await page.addScriptTag({ content: read('assets/js/pages/ajuda.js') });
      return page.locator('[data-help-faq][open]').evaluateAll((list) => list.map((item) => item.id));
    };
    assert.deepStrictEqual(await open('#boa-proposta'), ['boa-proposta']);
    await page.waitForFunction(() => { const box = document.getElementById('boa-proposta').getBoundingClientRect(); return box.top >= 0 && box.top < innerHeight; });
    // Outra resposta sem sair da página: abre a nova e fecha a anterior.
    await page.evaluate(() => { location.hash = '#seguranca'; });
    await page.waitForFunction(() => document.querySelectorAll('[data-help-faq][open]').length === 1 && document.getElementById('seguranca').open);
    assert.deepStrictEqual(await open('#suporte'), []);
    assert.deepStrictEqual(await open('#nao-existe'), []);
    console.log('Help links: PASS');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
