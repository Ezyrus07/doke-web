// No celular, tudo que se toca tem pelo menos 38 px de altura: dedo grande e mão trêmula acertam.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const MIN = 38;
// Mensagens tem dono próprio; as outras não são telas de quem usa o site no celular.
const pages = fs.readdirSync(root).filter((name) => name.endsWith('.html') && !/^(index|404|doke-ui|orcamento|mensagens|admin)/.test(name));

(async () => {
  const browser = await chromium.launch();
  const small = [];
  let turn = 0, seen = 0;
  try {
    await Promise.all([0, 1, 2, 3].map(async () => {
      while (turn < pages.length) {
        const name = pages[turn++];
        const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
        // Sem scripts, com tudo o que a página guarda escondido à mostra.
        await page.route('**/*', (route) => {
          const url = new URL(route.request().url());
          const file = path.join(root, decodeURIComponent(url.pathname));
          if (url.host !== 'kontrat.test' || file.endsWith('.js') || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.abort();
          return route.fulfill({ path: file });
        });
        await page.goto('http://kontrat.test/' + name);
        const found = await page.evaluate((min) => {
          document.querySelector('[data-doke-document-preloader]')?.remove();
          document.body.classList.add('doke-mobile-shell-mounted');
          document.querySelectorAll('main [hidden]').forEach((node) => { node.hidden = false; });
          let count = 0;
          const list = new Set();
          document.querySelectorAll('main :is(button, a[href], select, summary, [role="tab"], input[type="checkbox"], input[type="radio"])').forEach((node) => {
            const style = getComputedStyle(node);
            // Link no meio do texto cresce com a linha.
            if (style.display === 'inline' && node.tagName === 'A') return;
            // Dentro do campo de busca, tocar em volta já cai no campo; o tamanho é o mesmo de Mensagens.
            if (node.closest('.workspace-search')) return;
            // Na caixa de marcar, o toque vale na linha inteira.
            const target = node.matches('input') ? node.closest('label') || node : node;
            const box = target.getBoundingClientRect();
            if (!box.width || !box.height || getComputedStyle(target).visibility === 'hidden') return;
            count += 1;
            if (box.height < min) list.add(Math.round(box.height) + 'px ' + (target.className || target.localName));
          });
          return { count, list: [...list] };
        }, MIN);
        seen += found.count;
        found.list.forEach((item) => small.push(name + ' ' + item));
        await page.close();
      }
    }));
    assert.ok(seen > 120, 'mediu poucos botões: ' + seen);
    assert.deepStrictEqual(small.sort(), []);
    console.log('Touch targets: PASS (' + seen + ')');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
