// Texto precisa se destacar do fundo: 4,5 vezes, ou 3 quando é grande. É o que uma vista cansada consegue ler.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
// Mensagens tem dono próprio; as outras não são telas do site.
const pages = fs.readdirSync(root).filter((name) => name.endsWith('.html') && !/^(index|404|doke-ui|orcamento|mensagens)/.test(name));

function measure() {
  document.querySelector('[data-doke-document-preloader]')?.remove();
  document.querySelectorAll('main [hidden]').forEach((node) => { node.hidden = false; });
  const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  // O navegador desenha a cor: serve para qualquer jeito de escrevê-la no CSS.
  const read = (color) => {
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = color;
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (top, under) => [0, 1, 2].map((at) => top[at] * top[3] + under[at] * (1 - top[3]));
  const light = (color) => {
    const [r, g, b] = color.map((part) => (part / 255 <= 0.03928 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const pale = new Set();
  let count = 0;
  document.querySelectorAll('main *, footer *').forEach((node) => {
    if (![...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim())) return;
    if (node.closest('[aria-hidden="true"], :disabled, [aria-disabled="true"], .sr-only')) return;
    const box = node.getBoundingClientRect(), style = getComputedStyle(node);
    if (!box.width || !box.height || style.visibility === 'hidden') return;
    const layers = [];
    for (let at = node; at; at = at.parentElement) {
      const own = getComputedStyle(at);
      // Sobre foto, degradê ou transparência a conta não vale.
      if (own.backgroundImage !== 'none' || Number(own.opacity) < 1) return;
      layers.push(read(own.backgroundColor));
      if (layers.at(-1)[3] === 1) break;
    }
    const back = layers.reduceRight((under, layer) => over(layer, under), [255, 255, 255]);
    const [high, low] = [light(over(read(style.color), back)), light(back)].sort((a, b) => b - a);
    const size = parseFloat(style.fontSize);
    count += 1;
    if ((high + 0.05) / (low + 0.05) < (size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5)) {
      pale.add(((high + 0.05) / (low + 0.05)).toFixed(2) + ' ' + (node.className || node.localName) + ' "' + node.textContent.trim().slice(0, 30) + '"');
    }
  });
  return { count, pale: [...pale] };
}

(async () => {
  const browser = await chromium.launch();
  const found = [];
  let turn = 0, seen = 0;
  try {
    await Promise.all([0, 1, 2, 3].map(async () => {
      while (turn < pages.length) {
        const name = pages[turn++];
        const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
        await page.route('**/*', (route) => {
          const url = new URL(route.request().url());
          const file = path.join(root, decodeURIComponent(url.pathname));
          if (url.host !== 'kontrat.test' || file.endsWith('.js') || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.abort();
          return route.fulfill({ path: file });
        });
        await page.goto('http://kontrat.test/' + name);
        for (const width of [390, 1280]) {
          await page.setViewportSize({ width, height: 800 });
          const result = await page.evaluate(measure);
          seen += result.count;
          result.pale.forEach((item) => found.push(name + ' ' + width + ' ' + item));
        }
        await page.close();
      }
    }));
    assert.ok(seen > 500, 'mediu poucos textos: ' + seen);
    assert.deepStrictEqual(found.sort(), []);
    console.log('Text contrast: PASS (' + seen + ')');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
