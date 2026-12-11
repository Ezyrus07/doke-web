'use strict';

const catalog = document.querySelector('main');
const node = (tag, className, text = '') => {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
};
const tokenStyles = getComputedStyle(document.documentElement);
const tokenSamples = [
  ['Primária', '--color-primary', 'primary'],
  ['Azul profundo', '--color-primary-deep', 'deep'],
  ['Superfície neutra', '--color-surface-muted', 'muted'],
  ['Sucesso', '--color-success', 'success'],
  ['Atenção', '--color-warning', 'warning'],
  ['Erro', '--color-danger-strong', 'danger'],
  ['Espaçamento', '--space-6', 'space'],
  ['Raio de card', '--doke-radius-card', 'radius'],
  ['Borda', '--surface-border-strong', 'border'],
  ['Sombra de card', '--shadow-card', 'shadow']
];

for (const [label, token, variant] of tokenSamples) {
  const sample = node('figure', 'catalog-token');
  const preview = node('div', 'catalog-token__preview');
  preview.setAttribute('aria-hidden', 'true');
  if (['space', 'radius', 'border', 'shadow'].includes(variant)) {
    preview.append(node('span', 'catalog-token__' + variant));
  } else {
    preview.classList.add('catalog-token__' + variant);
  }
  const caption = node('figcaption', '');
  caption.append(node('strong', '', label), node('code', '', token),
    node('output', '', tokenStyles.getPropertyValue(token).trim()));
  sample.append(preview, caption);
  catalog.querySelector('[data-token-samples]').append(sample);
}

const buttonResult = catalog.querySelector('[data-button-result]');
catalog.querySelector('[data-button-samples]').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button) buttonResult.value = 'Botão acionado: ' + button.textContent + '.';
});

const emailDemo = catalog.querySelector('[data-demo-email]');
const emailState = catalog.querySelector('#estado-email');
emailDemo.addEventListener('input', () => {
  const valid = emailDemo.value !== '' && emailDemo.validity.valid;
  emailDemo.setAttribute('aria-invalid', String(!valid));
  if (valid) emailDemo.dataset.fieldState = 'success';
  else delete emailDemo.dataset.fieldState;
  emailState.classList.toggle('doke-field__success', valid);
  emailState.classList.toggle('doke-field__error', !valid);
  emailState.textContent = valid ? 'Endereço válido.' : 'Informe um endereço de e-mail válido.';
});

const searchDemo = catalog.querySelector('[data-control-search]');
searchDemo.addEventListener('submit', event => event.preventDefault());
searchDemo.querySelector('button').addEventListener('click', () => {
  const input = searchDemo.querySelector('input');
  input.value = '';
  input.focus();
});

const uploadDemo = catalog.querySelector('[data-demo-upload]');
uploadDemo.addEventListener('change', () => {
  const file = uploadDemo.files[0];
  uploadDemo.closest('.doke-upload-card').classList.toggle('has-file', Boolean(file));
  catalog.querySelector('[data-upload-demo-status]').textContent = file ? file.name : 'Selecione um arquivo de teste.';
});

const cardFixtures = [
  [{ id: 'fixture-montagem', title: 'Montagem de prateleiras', providerName: 'Beatriz Ramos', category: 'Montagem',
    location: 'Salvador, BA', priceValue: 120, rating: 4.9, reviewsCount: 18,
    tags: ['Instalação', 'Residencial'], image: '../../assets/img/community/covers/repairs-photo.jpg',
    providerAvatarUrl: '../../assets/img/community/covers/repairs-photo.jpg' }, {}],
  [{ id: 'fixture-pintura', title: 'Pintura de ambientes', providerName: 'Caio Silva', category: 'Pintura',
    location: 'Recife, PE', priceMode: 'quote', rating: 4.8, reviewsCount: 9, tags: ['Residencial'] }, { expanded: true }],
  [{ id: 'fixture-reparos', title: 'Pequenos reparos', providerName: 'Lúcia Martins', category: 'Reparos',
    location: 'Niterói, RJ', priceValue: 85, rating: 5, reviewsCount: 4, responseTime: 'No mesmo dia',
    image: 'data:image/png;base64,AA==', providerAvatarUrl: 'data:image/png;base64,AA==' }, { results: true }]
];

const cardResult = catalog.querySelector('[data-card-result]');
for (const [data, variant] of cardFixtures) {
  const card = Doke.publicServiceCard.create(data, variant);
  const favorite = card.querySelector('[data-service-favorite]');
  favorite.disabled = true;
  favorite.title = 'Favoritos indisponíveis na bancada';
  const action = card.querySelector('.doke-ad-card__cta');
  action.href = '#cards';
  action.addEventListener('click', event => {
    event.preventDefault();
    cardResult.value = 'Destino de teste para ' + data.title + '.';
  });
  catalog.querySelector('[data-cards]').append(card);
}

const modal = document.querySelector('[data-demo-modal]');
const modalResult = catalog.querySelector('[data-modal-result]');
const openForm = catalog.querySelector('[data-open-form]');
openForm.addEventListener('click', () => {
  modal.returnValue = '';
  modal.showModal();
});
modal.addEventListener('close', () => {
  modalResult.value = modal.returnValue === 'confirm'
    ? 'Referência de teste confirmada.'
    : 'Modal fechado.';
  openForm.focus({ preventScroll: true });
});
catalog.querySelector('[data-open-confirm]').addEventListener('click', async () => {
  const accepted = await DokeDialog.confirm('Esta confirmação altera o resultado exibido na bancada.', {
    title: 'Confirmar demonstração',
    confirmText: 'Confirmar'
  });
  modalResult.value = accepted ? 'Demonstração confirmada.' : 'Demonstração cancelada.';
});

const menuResult = catalog.querySelector('[data-menu-result]');
catalog.querySelector('#dropdowns').addEventListener('click', event => {
  const option = event.target.closest('[role="option"], [data-menu-action]');
  if (option) menuResult.value = 'Selecionado: ' + option.textContent.trim() + '.';
});

const stepLabels = ['Dados', 'Pessoas', 'Revisão', 'Preferências de horário', 'Disponibilidade da equipe',
  'Região de atendimento', 'Materiais necessários', 'Informações complementares', 'Validação dos dados',
  'Revisão dos campos', 'Ajustes da solicitação', 'Confirmar solicitação'];
const stepper = catalog.querySelector('[data-stepper]');
const stepList = stepper.querySelector('ol');
const stepBack = catalog.querySelector('[data-step-back]');
const stepNext = catalog.querySelector('[data-step-next]');
const stepResult = catalog.querySelector('[data-step-result]');
let stepCount = 3;
let stepIndex = 0;

function renderSteps(reveal = false) {
  stepper.classList.toggle('doke-stepper--wide-labels', stepCount > 5);
  const items = stepLabels.slice(0, stepCount).map((label, index) => {
    const item = node('li', 'doke-stepper__item');
    const control = node('button', 'doke-stepper__control');
    const marker = node('span', 'doke-stepper__marker');
    control.type = 'button';
    control.dataset.stepIndex = String(index);
    control.disabled = index > stepIndex;
    control.classList.toggle('is-complete', index < stepIndex);
    if (index === stepIndex) control.setAttribute('aria-current', 'step');
    marker.setAttribute('aria-hidden', 'true');
    marker.append(node('span', '', String(index + 1)));
    control.append(marker, node('span', 'sr-only', 'Etapa ' + (index + 1) + ' de ' + stepCount + '.'),
      node('span', 'doke-stepper__label', label), node('span', 'sr-only doke-stepper__completed', 'Etapa concluída'));
    item.append(control);
    return item;
  });
  stepList.replaceChildren(...items);
  stepBack.disabled = stepIndex === 0;
  stepNext.disabled = stepIndex === stepCount - 1;
  stepResult.value = 'Etapa ' + (stepIndex + 1) + ' de ' + stepCount + '. ' + stepLabels[stepIndex] + '.';
  if (reveal) stepper.querySelector('[aria-current="step"]').scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

catalog.querySelector('[data-stepper-size]').addEventListener('click', event => {
  const button = event.target.closest('[data-steps]');
  if (!button) return;
  stepCount = Number(button.dataset.steps);
  stepIndex = 0;
  for (const option of event.currentTarget.querySelectorAll('button')) {
    option.setAttribute('aria-pressed', String(option === button));
  }
  renderSteps();
});
stepList.addEventListener('click', event => {
  const option = event.target.closest('[data-step-index]');
  if (!option) return;
  stepIndex = Number(option.dataset.stepIndex);
  renderSteps(true);
  stepper.querySelector('[aria-current="step"]').focus({ preventScroll: true });
});
stepNext.addEventListener('click', () => { stepIndex += 1; renderSteps(true); });
stepBack.addEventListener('click', () => { stepIndex -= 1; renderSteps(true); });
renderSteps();

const readBoundary = catalog.querySelector('[data-state-boundary="catalog-read"]');
const outcomeSelect = catalog.querySelector('[data-read-outcome]');
const queryButton = catalog.querySelector('[data-read-query]');
const refreshButton = catalog.querySelector('[data-read-refresh]');
const retryButton = catalog.querySelector('[data-state-retry]');
const readStatus = catalog.querySelector('[data-read-status]');
let reading = false;

const readStatusText = {
  ready: '1 solicitação disponível.',
  empty: 'Consulta concluída sem resultados.',
  error: 'Falha confirmada no serviço.',
  offline: 'Sem conexão.',
  read_only: 'Acesso somente leitura.'
};

function simulateRead(keepContent) {
  if (reading) return;
  const outcome = outcomeSelect.value;
  const retain = keepContent && !readBoundary.querySelector('[data-state-content]').hidden;
  const phase = retain ? 'refreshing' : 'loading';
  const accepted = Doke.viewState.set(readBoundary, phase, { retainContent: retain, message: '' });
  if (!accepted) return;
  reading = true;
  queryButton.disabled = true;
  refreshButton.disabled = true;
  outcomeSelect.disabled = true;
  readStatus.textContent = retain ? 'Revalidando solicitações…' : 'Consultando solicitações…';

  window.setTimeout(() => {
    Doke.viewState.set(readBoundary, outcome, {
      confirmedEmpty: outcome === 'empty',
      retainContent: outcome === 'offline' && retain,
      message: ''
    });
    readStatus.textContent = readStatusText[outcome];
    reading = false;
    queryButton.disabled = false;
    refreshButton.disabled = readBoundary.querySelector('[data-state-content]').hidden;
    outcomeSelect.disabled = false;
  }, 500);
}

queryButton.addEventListener('click', () => simulateRead(false));
refreshButton.addEventListener('click', () => simulateRead(true));
retryButton.addEventListener('click', () => {
  readStatus.focus({ preventScroll: true });
  simulateRead(false);
});

const sendBoundary = catalog.querySelector('[data-state-boundary="catalog-submit"]');
const sendButton = catalog.querySelector('[data-action-send]');
const sendStatus = catalog.querySelector('[data-action-status]');
sendButton.addEventListener('click', () => {
  if (sendButton.disabled) return;
  if (sendBoundary.dataset.viewState === 'success') {
    Doke.viewState.set(sendBoundary, 'ready', { message: '' });
  }
  if (!Doke.viewState.set(sendBoundary, 'submitting', { message: '' })) return;
  Doke.stateContracts.setActionState(sendButton, 'submitting');
  sendStatus.textContent = 'Enviando demonstração.';
  window.setTimeout(() => {
    Doke.viewState.set(sendBoundary, 'success', { message: '' });
    Doke.stateContracts.setActionState(sendButton, 'success');
    sendStatus.textContent = 'Demonstração concluída.';
  }, 500);
});
