// Texto escrito por alguém (ou vindo do endereço da página) aparece como texto; nunca vira código.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('playwright');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const attack = '"><img src=x onerror="window.hacked=true">';

function piece(file, start) {
  const source = read(file), from = source.indexOf(start);
  assert.ok(from > 0, file + ' sem ' + start);
  const indent = source.slice(source.lastIndexOf('\n', from) + 1, from);
  return source.slice(from, source.indexOf('\n' + indent + '};', from) + indent.length + 3);
}

(async () => {
  const browser = await chromium.launch();
  try {
    const run = async (work) => {
      const page = await browser.newPage();
      await page.setContent('<main></main>');
      const text = await work(page);
      await page.waitForTimeout(150);
      assert.strictEqual(await page.evaluate(() => window.hacked), undefined, 'o texto virou código');
      await page.close();
      return text;
    };

    // Foto: o texto dela vem do nome do arquivo ou do título do anúncio.
    const alt = await run(async (page) => {
      await page.addScriptTag({ content: read('assets/js/components/media-lightbox.js') });
      return page.evaluate((attack) => {
        const src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
        window.DokeMediaLightbox.open({ items: [{ src, alt: attack }, { src, alt: 'Sala' }] });
        return document.querySelector('.doke-media-lightbox__thumb img').alt;
      }, attack);
    });
    assert.strictEqual(alt, attack, 'o texto da foto continua inteiro');

    // Sugestões e histórico: o termo pode vir de um link.
    for (const file of ['assets/js/pages/search-results.js', 'assets/js/pages/home/search.js']) {
      const label = await run(async (page) => {
        await page.addScriptTag({ content: 'const searchItemIcon = () => "";' + piece(file, 'const createSuggestionButton = ') + 'window.make = createSuggestionButton;' });
        return page.evaluate((attack) => {
          const button = window.make({ label: attack, meta: attack, badge: attack, value: attack });
          document.body.append(button);
          return button.querySelector('.search-suggestion__label').textContent;
        }, attack);
      });
      assert.strictEqual(label, attack, file);
    }

    // Aviso da carteira.
    await run(async (page) => {
      await page.addScriptTag({ content: 'const toastRegion = document.body;' + piece('assets/js/pages/carteira.js', 'const showWalletToast = ') + 'window.toast = showWalletToast;' });
      await page.evaluate((attack) => window.toast(attack), attack);
    });
  } finally { await browser.close(); }

  assert.ok(!read('assets/js/pages/search-results.js').includes("${item.title || ''}"), 'o cartão da busca é um só, o público');
  assert.ok(!/<strong>\$\{item\.titulo/.test(read('assets/js/pages/home.js')), 'nome do endereço é texto');
  console.log('Text never runs as code: PASS');
})().catch((error) => { console.error(error); process.exitCode = 1; });
