#!/usr/bin/env node
const fs = require('fs');
const path = require('path');

const root = process.cwd();
const failures = [];

function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

function hasClassInElement(html, token, required) {
  const matches = (html.match(/<[^>]+class="[^"]+"[^>]*>/g) || []).filter((tag) => {
    const classAttr = tag.match(/class="([^"]+)"/)?.[1] || '';
    return classAttr.split(/\s+/).includes(token);
  });
  if (!matches.length) {
    failures.push(`${token}: nenhum elemento encontrado`);
    return;
  }
  for (const tag of matches) {
    for (const cls of required) {
      const classAttr = tag.match(/class="([^"]+)"/)?.[1] || '';
      if (!new RegExp(`(^|\\s)${cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`).test(classAttr)) {
        failures.push(`${token}: elemento sem ${cls}`);
      }
    }
  }
}

const expectations = {
  'index.html': [
    ['before-after-preview', ['doke-overlay']],
    ['before-after-preview__scrim', ['doke-overlay__backdrop']],
    ['before-after-preview__dialog', ['doke-overlay__surface']],
  ],
  'resultados.html': [
    ['before-after-preview', ['doke-overlay']],
    ['before-after-preview__scrim', ['doke-overlay__backdrop']],
    ['before-after-preview__dialog', ['doke-overlay__surface']],
  ],
  'novidades.html': [
    ['news-detail-modal', ['doke-overlay']],
    ['news-detail-modal__backdrop', ['doke-overlay__backdrop']],
    ['news-detail-modal__panel', ['doke-overlay__surface']],
    ['news-detail-modal__header', ['doke-overlay__header']],
    ['news-detail-modal__body', ['doke-overlay__body']],
    ['news-detail-modal__actions', ['doke-overlay__actions']],
  ],
  'pagamento-profissional.html': [
    ['doke-system-dialog', ['doke-system-dialog']],
    ['doke-system-dialog__surface', ['doke-system-dialog__surface']],
    ['payment-finish-modal', ['doke-overlay']],
    ['payment-finish-modal__backdrop', ['doke-overlay__backdrop']],
    ['payment-finish-modal__card', ['doke-overlay__surface']],
    ['payment-finish-panel', ['doke-overlay__body']],
    ['payment-finish-actions', ['doke-overlay__actions']],
  ],
  'anunciar-servico.html': [
    ['doke-system-dialog', ['doke-system-dialog']],
    ['doke-system-dialog__surface', ['doke-system-dialog__surface']],
    ['doke-system-dialog__actions', ['doke-system-dialog__actions']],
  ],
  'tornar-profissional.html': [
    ['doke-system-dialog', ['doke-system-dialog']],
  ],
  'verificacao-profissional.html': [
    ['doke-system-dialog', ['doke-system-dialog']],
  ],
  'carteira.html': [
    ['wallet-window', ['doke-system-dialog']],
  ],
  'comunidade.html': [
    ['community-request-modal', ['doke-overlay']],
    ['community-request-modal__backdrop', ['doke-overlay__backdrop']],
    ['community-request-modal__dialog', ['doke-overlay__surface']],
    ['community-action-modal', ['doke-overlay']],
    ['community-action-modal__backdrop', ['doke-overlay__backdrop']],
    ['community-action-modal__dialog', ['doke-overlay__surface']],
    ['community-action-modal__header', ['doke-overlay__header']],
    ['community-action-modal__body', ['doke-overlay__body']],
    ['community-action-modal__actions', ['doke-overlay__actions']],
  ],
  'orcamento.html': [
    ['budget-success-modal', ['doke-native-overlay']],
    ['budget-success-modal__dialog', ['doke-overlay__surface']],
  ],
  'mensagens.html': [
    ['charge-modal', ['doke-native-overlay']],
    ['charge-modal__surface', ['doke-overlay__surface']],
    ['charge-modal__header', ['doke-overlay__header']],
    ['charge-modal__body', ['doke-overlay__body']],
    ['charge-modal__actions', ['doke-overlay__actions']],
  ],
  'pedidos.html': [
    ['orders-panel-scrim', ['doke-overlay__backdrop']],
    ['orders-sidepanel', ['doke-overlay__surface']],
    ['orders-sidepanel__header', ['doke-overlay__header']],
    ['orders-sidepanel__body', ['doke-overlay__body']],
  ],
};

for (const [file, rules] of Object.entries(expectations)) {
  const html = read(file);
  for (const [token, required] of rules) {
    hasClassInElement(html, token, required);
  }
}

const budgetAddress = 'assets/js/patterns/budget-address.js';
for (const file of ['orcamento.html', 'detalhe-anuncio.html', 'perfil.html']) {
  const html = read(file);
  const entry = file === 'orcamento.html' ? 'assets/js/pages/orcamento.js' : 'assets/js/patterns/budget-flow.js';
  if (!html.includes(budgetAddress) || html.indexOf(budgetAddress) > html.indexOf(entry)) {
    failures.push(`${file}: carregar o diálogo de endereço antes do controlador de orçamento`);
  }
}
for (const token of ['createElement("dialog")', 'doke-system-dialog__surface--wide', 'doke-system-dialog__actions']) {
  if (!read(budgetAddress).includes(token)) failures.push(`${budgetAddress}: contrato de diálogo sem ${token}`);
}

const cepComponent = 'assets/js/components/cep-dialog.js';
for (const [file, trigger] of [['index.html', 'data-home-cep-fill'], ['resultados.html', 'data-results-cep-fill']]) {
  const html = read(file);
  if (!html.includes(cepComponent)) failures.push(`${file}: componente compartilhado de CEP ausente`);
  if (!new RegExp(`<button[^>]*${trigger}[^>]*aria-haspopup="dialog"[^>]*>`).test(html)) {
    failures.push(`${file}: acionador de CEP sem semântica de diálogo`);
  }
}
const cepDialog = read(cepComponent);
for (const token of ["createElement('dialog')", 'doke-system-dialog__surface', 'doke-system-dialog__header', 'doke-system-dialog__actions']) {
  if (!cepDialog.includes(token)) failures.push(`${cepComponent}: contrato de diálogo sem ${token}`);
}

// O visualizador de Workers é um só, montado pelo componente, como o diálogo de CEP.
const workerViewer = 'assets/js/pages/home/workers.js';
for (const token of ['worker-preview worker-preview--centered doke-overlay', 'worker-preview__scrim doke-overlay__backdrop', 'worker-preview__stage doke-overlay__surface']) {
  if (!read(workerViewer).includes(token)) failures.push(`${workerViewer}: contrato de overlay sem ${token}`);
}

const modalCss = read('assets/css/components/overlays/modal.css');
for (const token of ['.doke-overlay', '.doke-overlay__backdrop', '.doke-overlay__surface', '.doke-overlay__header', '.doke-overlay__body', '.doke-overlay__actions']) {
  if (!modalCss.includes(token)) failures.push(`modal.css não declara ${token}`);
}

const overlayCss = read('assets/css/components/overlays/overlay-contract.css');
for (const token of ['.doke-overlay', '.doke-native-overlay', '.doke-overlay__backdrop', '.doke-overlay__surface', '.doke-overlay__header', '.doke-overlay__body', '.doke-overlay__actions']) {
  if (!overlayCss.includes(token)) failures.push(`overlay-contract.css não declara ${token}`);
}

const unsafePanel = read('comunidade-interna.html');
if (/community-room-panel[^"<]*\bdoke-overlay\b/.test(unsafePanel)) {
  failures.push('community-room-panel não deve consumir doke-overlay enquanto não usar hidden/display contract');
}

if (failures.length) {
  console.error('audit:overlay-modal-contract falhou:');
  for (const f of failures) console.error(`- ${f}`);
  process.exit(1);
}
console.log('audit:overlay-modal-contract OK');
