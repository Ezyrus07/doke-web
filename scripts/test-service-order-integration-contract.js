#!/usr/bin/env node
/* Doke service -> order integration contract.
   Validates the browser service and canonical backend with synthetic transports:
   professional service -> public discovery -> budget URL -> client order snapshot ->
   conversation -> service edit/deactivation/archive without mutating the order. */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { equal, rejects } = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const ordersAuthority = require('../backend/modules/orders/orders-service');
const messagingAuthority = require('../backend/modules/messaging/messaging-service');

const projectRoot = path.resolve(__dirname, '..');
const storage = Object.create(null);
const listeners = Object.create(null);
const clientId = '22222222-2222-4222-8222-222222222222';
let currentUser = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Profissional Doke',
  role: 'professional',
  initials: 'PD',
  avatarInitials: 'PD'
};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function assertRejects(operation, message) {
  let rejected = false;
  try { await operation; }
  catch (error) { rejected = true; }
  assert(rejected, message);
}

const context = {
  console,
  Date,
  Intl,
  Math,
  JSON,
  Promise,
  setTimeout,
  clearTimeout,
  setInterval: () => 0,
  clearInterval: () => {},
  Blob,
  Uint8Array,
  atob,
  URLSearchParams,
  encodeURIComponent,
  fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve([]) }),
  localStorage: {
    getItem: (key) => Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : null,
    setItem: (key, value) => { storage[key] = String(value); },
    removeItem: (key) => { delete storage[key]; }
  },
  CustomEvent: function CustomEvent(type, options) {
    this.type = type;
    this.detail = options && options.detail;
  },
  document: {
    readyState: 'loading',
    addEventListener: (type, callback) => {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(callback);
    },
    dispatchEvent: (event) => {
      (listeners[event.type] || []).forEach((callback) => callback(event));
    }
  },
  location: { search: '', href: 'http://localhost:4173/inicio.html' },
  Doke: {
    runtimeConfig: { environment: 'local', ordersMockDevelopment: false },
    mockData: { load: () => Promise.resolve([]) }
  }
};
context.window = context;

const remoteServiceId = '44444444-4444-4444-8444-444444444444';
const remoteRows = new Map();
const remoteVersions = new Map();
const canonicalOrders = new Map();
const canonicalConversations = new Map();
let failNextConversation = false;
// Synthetic signed-upload intents and bytes never leave this test process.
const signedMediaUrls = [];
const signedUploadPaths = [];

function createQuery(table) {
  let mode = 'select';
  let payload = null;
  let filters = [];
  const query = {
    select() { return this; },
    in(column, values) { filters.push([column, values.map(String)]); return this; },
    eq(column, value) { filters.push([column, String(value)]); return this; },
    delete() { mode = 'delete'; return this; },
    insert(rows) { mode = 'insert'; payload = rows; return this; },
    upsert(row) { mode = 'upsert'; payload = row; return this; },
    single() { return this.execute(true); },
    maybeSingle() { return this.execute(true, true); },
    execute(single = false, maybe = false) {
      if (table === 'orders' || table === 'conversations') {
        const store = table === 'orders' ? canonicalOrders : canonicalConversations;
        if (table === 'conversations' && mode === 'insert') {
          const queryOrder = canonicalOrders.get(payload.order_id);
          assert(queryOrder && queryOrder.status === 'accepted');
          assert(queryOrder.client_id === currentUser.id || queryOrder.professional_id === currentUser.id);
          if ([...store.values()].some(row => row.order_id === payload.order_id)) {
            return Promise.resolve({ error: { code: '23505' } });
          }
          const row = { id: randomUUID(), ...payload };
          store.set(row.id, row);
          return Promise.resolve({ data: row });
        }
        assert(mode === 'select', 'Orders and conversations require canonical commands.');
        const rows = [...store.values()].filter(row =>
          (row.client_id === currentUser.id || row.professional_id === currentUser.id)
          && filters.every(([key, value]) => String(row[key] || '') === value));
        return Promise.resolve({ data: single ? (rows[0] || null) : rows });
      }
      if (table === 'services') {
        if (mode === 'upsert') {
          const row = { ...payload, id: remoteServiceId, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), service_media: [] };
          remoteRows.set(String(row.external_id), row);
          return Promise.resolve({ data: row, error: null });
        }
        const rows = Array.from(remoteRows.values());
        const filtered = filters.reduce((items, [column, value]) => items.filter((item) =>
          Array.isArray(value) ? value.includes(String(item[column] || '')) : String(item[column] || '') === value
        ), rows);
        return Promise.resolve({ data: single ? (filtered[0] || null) : filtered, error: null });
      }
      if (table === 'service_versions') {
        const matches = Array.from(remoteVersions.values()).filter((row) => filters.every(([column, value]) => String(row[column] || '') === value));
        return Promise.resolve({ data: single ? (matches[0] || null) : matches, error: null });
      }
      if (table === 'service_media') return Promise.resolve({ data: mode === 'insert' ? (payload || []) : [], error: null });
      return Promise.resolve({ data: single || maybe ? null : [], error: null });
    },
    then(resolve, reject) { return this.execute(false).then(resolve, reject); }
  };
  return query;
}

const fakeSupabaseClient = {
  auth: {
    getSession: () => Promise.resolve({ data: { session: { user: currentUser } }, error: null })
  },
  storage: {
    from: () => ({
      upload: (objectPath) => Promise.resolve({ data: { path: objectPath }, error: null }),
      uploadToSignedUrl: (objectPath, token, file) => {
        assert(typeof token === 'string' && token.startsWith('synthetic-token-'), 'Signed upload requires a synthetic token.');
        assert(file instanceof Blob, 'Signed upload must receive a Blob.');
        signedUploadPaths.push(objectPath);
        return Promise.resolve({ data: { path: objectPath }, error: null });
      },
      getPublicUrl: (objectPath) => ({ data: { publicUrl: `https://storage.example.test/${objectPath}` } })
    })
  },
  from: (table) => createQuery(table),
  async rpc(name, args) {
    if (name === 'create_order_command') {
      const service = [...remoteRows.values()].find(row => [row.id, row.external_id].includes(args.p_service_ref));
      const version = service && remoteVersions.get(service.approved_version_id);
      assert(version && version.review_status === 'approved');
      equal(args.p_metadata.serviceSnapshot, undefined, 'Server must discard client snapshots.');
      const order = {
        id: randomUUID(), client_id: currentUser.id, professional_id: service.professional_id,
        service_id: service.id, status: 'requested', title: args.p_title, description: args.p_description,
        city: args.p_city, state: args.p_state, metadata: args.p_metadata, service_version_id: version.id,
        service_snapshot: { ...version.snapshot, serviceId: service.id, serviceExternalId: service.external_id }
      };
      canonicalOrders.set(order.id, order);
      return { data: order };
    }
    equal(name, 'transition_order_status');
    const order = canonicalOrders.get(args.p_order_id);
    assert(order && order.professional_id === currentUser.id && order.status === args.p_expected_status);
    equal(args.p_next_status, 'accepted');
    order.status = args.p_next_status;
    return { data: order };
  }
};

context.DOKE_SUPABASE_CONFIG = {
  enabled: true,
  servicesEnabled: true,
  ordersEnabled: false,
  messagesEnabled: false,
  notificationsEnabled: false,
  url: 'https://staging.example.test',
  anonKey: 'public-test-key'
};
context.supabase = { createClient: () => fakeSupabaseClient };
context.DokeSupabase = {
  getClient: () => fakeSupabaseClient,
  invokeSelfService: (operation, args = {}) => {
    if (operation === 'prepare_service_media_uploads') {
      assert(String(args.p_external_id || '').startsWith('service_'), 'Upload intent must reference the service.');
      const files = args.p_files || [];
      assert(files.length >= 1 && files.length <= 3, 'Signed upload must enforce the image count.');
      const uploads = files.filter((item) => item.kind === 'upload').map((item) => {
        const objectPath = 'synthetic/' + args.p_external_id + '/' + item.fileName;
        signedMediaUrls.push('https://storage.example.test/' + objectPath);
        return { bucket: 'service-media', path: objectPath, token: 'synthetic-token-' + item.sortOrder, sortOrder: item.sortOrder, type: item.type };
      });
      return Promise.resolve({ intentId: 'synthetic-media-intent', uploads });
    }
    if (operation === 'transition_owned_service_lifecycle') {
      const row = remoteRows.get(String(args.p_service_ref || ''));
      assert(row, 'Lifecycle operation requires an existing service.');
      if (args.p_action === 'pause') row.status = 'paused';
      else if (args.p_action === 'reactivate') row.status = 'published';
      else if (args.p_action === 'archive') { row.status = 'archived'; row.pending_version_id = null; }
      else throw new Error('Unexpected lifecycle action: ' + args.p_action);
      row.updated_at = new Date().toISOString();
      return Promise.resolve({ serviceId: row.id, externalId: row.external_id, publicStatus: row.status, moderationStatus: row.moderation_status, action: args.p_action, changed: true });
    }
    assert(operation === 'submit_service_for_review', 'Unexpected self-service operation: ' + operation);
    const snapshot = args.p_snapshot || {};
    const existing = remoteRows.get(String(args.p_external_id || ''));
    const publicStatus = existing ? (existing.status || 'published') : 'draft';
    const versionId = existing ? '77777777-7777-4777-8777-777777777777' : '55555555-5555-4555-8555-555555555555';
    remoteVersions.set(versionId, {
      id: versionId, service_id: remoteServiceId, professional_id: currentUser.id,
      version_number: existing ? 2 : 1, review_status: 'pending_review',
      snapshot: { ...snapshot, images: signedMediaUrls.slice() },
      change_class: args.p_change_class || 'critical', submitted_at: new Date().toISOString()
    });
    if (existing) {
      existing.pending_version_id = versionId;
      existing.moderation_status = 'changes_pending_review';
    }
    if (!existing) {
      remoteRows.set(String(args.p_external_id || snapshot.id || ''), {
        id: remoteServiceId, external_id: String(args.p_external_id || snapshot.id || ''), professional_id: currentUser.id,
        title: snapshot.title, status: 'draft', moderation_status: 'pending_review', approved_version_id: null,
        pending_version_id: '55555555-5555-4555-8555-555555555555', metadata: snapshot,
        service_media: signedMediaUrls.map((url, index) => ({ url, sort_order: index }))
      });
    }
    return Promise.resolve({
      serviceId: remoteServiceId, externalId: String(args.p_external_id || snapshot.id || ''),
      versionId, versionNumber: existing ? 2 : 1,
      moderationStatus: existing ? 'changes_pending_review' : 'pending_review', publicStatus,
      mediaUrls: signedMediaUrls.slice(),
      submittedAt: new Date().toISOString(), changeClass: args.p_change_class || 'critical',
      visibilityAction: 'keep_public', riskFlags: [], classificationReasons: []
    });
  }
};

context.Doke.session = { getCurrentUser: () => currentUser };
context.Doke.services = {
  professionalAccess: {
    ACTIONS: Object.freeze({ PUBLISH_SERVICE: 'publish_service' }),
    assert: () => Promise.resolve({
      user: currentUser,
      professionalProfile: { id: 'profile_profissional_demo', status: 'active' },
      verification: { status: 'verified' }
    })
  }
};

const sandbox = vm.createContext(context);
function runAsset(relativePath) {
  const filename = path.join(projectRoot, relativePath);
  vm.runInContext(fs.readFileSync(filename, 'utf8'), sandbox, { filename: relativePath });
}

[
  'assets/js/repositories/services-repository.js',
  'assets/js/services/service-media-upload-service.js',
  'assets/js/services/services-service.js',
  'assets/js/repositories/orders-repository.js',
  'assets/js/repositories/messages-repository.js',
  'assets/js/repositories/notifications-repository.js',
  'assets/js/services/notification-service.js',
  'assets/js/services/message-command-executor.js',
  'assets/js/services/message-service.js',
  'assets/js/services/orders-service.js'
].forEach(runAsset);

function setUser(user) {
  currentUser = user;
}

context.Doke.repositoryBoundary = {
  getDataProviderStatus: () => ({ activeProvider: 'api', apiReady: true }),
  hasProvider: name => name === 'api',
  getProvider(name) {
    equal(name, 'api');
    return {
      async action(resource, payload) {
        equal(resource, 'conversations');
        equal(payload.action, 'createForOrder');
        if (failNextConversation) {
          failNextConversation = false;
          const error = new Error('Synthetic conversation transport failure');
          error.status = 403;
          throw error;
        }
        const data = await messagingAuthority.createConversationForOrder({ supabase: fakeSupabaseClient }, currentUser, payload.orderId);
        return { data, acknowledgement: { commandId: payload.commandId, action: payload.action, status: 'accepted' } };
      }
    };
  },
  create(resource, body) {
    equal(resource, 'orders');
    return ordersAuthority.createOrder({ supabase: fakeSupabaseClient, body }, currentUser);
  },
  getById(resource, id) {
    equal(resource, 'orders');
    return ordersAuthority.getOrder({ supabase: fakeSupabaseClient }, currentUser, id);
  },
  action(resource, action, body) {
    equal(resource, 'orders');
    equal(action, 'accept');
    return ordersAuthority.acceptOrder({ supabase: fakeSupabaseClient }, currentUser, body.id);
  }
};

async function main() {
  const Doke = context.Doke;
  const servicePayload = {
    id: 'service_marketplace_stabilization',
    title: 'Montagem de móveis planejados',
    category: 'Montagem de móveis',
    specialty: 'Móveis planejados',
    shortDescription: 'Montagem cuidadosa com acabamento profissional.',
    description: 'Montagem e desmontagem de móveis planejados com organização, proteção e conferência final.',
    priceType: 'A partir de',
    priceValue: 180,
    priceLabel: 'R$ 180',
    billingUnit: 'Por serviço',
    location: 'Salvador, BA',
    serviceRegion: 'Salvador, BA',
    serviceMode: 'Atendimento presencial',
    availabilitySchedule: [
      { day: 'monday', label: 'Segunda', start: '08:00', end: '18:00' },
      { day: 'saturday', label: 'Sábado', start: '08:00', end: '13:00' }
    ],
    includedItems: 'Ferramentas, proteção do ambiente',
    excludedItems: 'Peças de reposição',
    tags: ['Atendimento rápido', 'Garantia do serviço'],
    image: 'data:image/png;base64,c2VydmljZQ==',
    images: ['data:image/png;base64,c2VydmljZQ==']
  };

  const submittedService = await Doke.services.services.create(servicePayload);
  assert(submittedService.status === 'draft', 'Serviço novo deve permanecer fora do catálogo enquanto aguarda análise.');
  assert(submittedService.moderationStatus === 'pending_review', 'Serviço novo deve registrar revisão pendente.');
  assert(submittedService.ownerId === currentUser.id && submittedService.professionalProfileId === 'profile_profissional_demo', 'Serviço deve preservar proprietário e perfil profissional.');

  const approvedRow = remoteRows.get(submittedService.id);
  approvedRow.status = 'published';
  approvedRow.moderation_status = 'published';
  approvedRow.approved_version_id = approvedRow.pending_version_id;
  remoteVersions.get(approvedRow.approved_version_id).review_status = 'approved';
  approvedRow.pending_version_id = null;
  approvedRow.updated_at = new Date().toISOString();
  Doke.repositories.services.clearCache();
  const service = await Doke.services.services.getById(submittedService.id);
  assert(service.status === 'active', 'Após aprovação, o serviço deve entrar no catálogo como ativo.');

  const publicServices = await Doke.services.services.list({ fresh: true });
  assert(publicServices.some((item) => item.id === service.id), 'Serviço ativo deve aparecer na descoberta pública.');
  assert(Doke.services.services.getDetailUrl(service) === 'detalhe-anuncio.html?id=' + encodeURIComponent(service.id), 'URL de detalhe deve preservar serviceId.');
  const budgetUrl = Doke.services.services.getBudgetUrl(service);
  assert(budgetUrl.includes('serviceId=' + encodeURIComponent(service.id)), 'URL de orçamento deve preservar serviceId.');
  assert(budgetUrl.includes('professionalId=' + encodeURIComponent(service.professionalId)), 'URL de orçamento deve preservar professionalId.');

  setUser({ id: clientId, name: 'Cliente Doke', role: 'client', initials: 'CD' });
  const order = await Doke.services.orders.create({
    serviceId: service.id,
    professionalId: service.professionalId,
    providerId: service.providerId,
    professionalProfileId: service.professionalProfileId,
    providerName: service.providerName,
    providerInitials: service.providerInitials,
    serviceTitle: service.title,
    title: service.title,
    serviceSnapshot: {
      id: service.id,
      title: service.title,
      category: service.category,
      shortDescription: service.shortDescription,
      providerId: service.providerId,
      professionalProfileId: service.professionalProfileId,
      providerName: service.providerName,
      providerInitials: service.providerInitials,
      priceMode: service.priceType,
      priceValue: service.priceValue,
      priceLabel: service.priceLabel,
      billingUnit: service.billingUnit,
      location: service.location,
      serviceMode: service.serviceMode,
      availabilitySchedule: service.availabilitySchedule,
      includedItems: service.includedItems,
      excludedItems: service.excludedItems,
      image: service.images[0] || service.image,
      images: service.images
    },
    requestType: 'Orçamento para execução',
    scope: 'Quarto completo',
    location: 'Rua de teste, Salvador - BA',
    details: 'Montar guarda-roupa e instalar portas.',
    attachments: []
  });

  assert(order.status === 'pending', 'Pedido deve nascer pending.');
  assert(order.serviceId === remoteServiceId && order.serviceSnapshot.serviceExternalId === service.id,
    'Pedido deve guardar a identidade canônica e a referência pública do anúncio.');
  assert(order.serviceMode === service.serviceMode, 'Pedido deve recuperar modalidade pelo snapshot.');
  assert(order.serviceBillingUnit === service.billingUnit, 'Pedido deve recuperar unidade de cobrança pelo snapshot.');
  assert(order.serviceAvailabilitySchedule.length === 2, 'Pedido deve recuperar agenda pelo snapshot.');
  assert(order.serviceIncludedItems === service.includedItems, 'Pedido deve recuperar itens incluídos pelo snapshot.');
  assert(order.serviceExcludedItems === service.excludedItems, 'Pedido deve recuperar itens excluídos pelo snapshot.');
  assert(signedUploadPaths.length === 1 && signedMediaUrls.length === 1, 'Upload assinado sintético deve registrar uma única mídia.');
  assert(order.serviceImages.length === 1 && order.serviceImage === service.images[0] && service.images[0] === signedMediaUrls[0], 'Pedido deve preservar a mídia canônica assinada no snapshot.');
  assert(order.attachments.length === 0, 'O pedido criado não deve substituir o fluxo de anexos privados posterior à gravação.');

  await assertRejects(messagingAuthority.createConversationForOrder({ supabase: fakeSupabaseClient }, currentUser, order.id),
    'Antes do aceite o comando de conversa deve negar a abertura.');
  assert(canonicalConversations.size === 0, 'A recusa antes do aceite não pode criar conversa.');

  const reloadedOrder = await Doke.services.orders.getById(order.id);
  assert(reloadedOrder && reloadedOrder.serviceSnapshot && reloadedOrder.serviceSnapshot.title === service.title, 'Snapshot deve sobreviver à leitura do repository.');

  setUser({ id: '33333333-3333-4333-8333-333333333333', name: 'Outro profissional', role: 'professional', initials: 'OP' });
  await assertRejects(
    Doke.services.services.updateOwned(service.id, { title: 'Alteração indevida' }),
    'Profissional sem propriedade não pode editar o anúncio.'
  );

  setUser({ id: '11111111-1111-4111-8111-111111111111', name: 'Profissional Doke', role: 'professional', initials: 'PD' });
  const editedCandidate = await Doke.services.services.updateOwned(service.id, {
    title: 'Montagem de móveis atualizada',
    priceLabel: 'R$ 220',
    availabilitySchedule: [{ day: 'friday', label: 'Sexta', start: '09:00', end: '17:00' }]
  });
  assert(editedCandidate.title === 'Montagem de móveis atualizada', 'Edição deve produzir o candidato versionado.');
  assert(editedCandidate.moderationStatus === 'changes_pending_review', 'Edição aprovada deve entrar em análise sem substituir a versão pública.');
  const editedService = await Doke.services.services.getById(service.id);
  assert(editedService.title === service.title, 'Versão pública aprovada deve permanecer imutável durante a análise.');

  setUser({ id: clientId, name: 'Cliente Doke', role: 'client', initials: 'CD' });
  const immutableOrder = await Doke.services.orders.getById(order.id);
  assert(immutableOrder.serviceTitle === service.title, 'Edição do anúncio não pode alterar o título histórico do pedido.');
  assert(immutableOrder.serviceSnapshot.priceLabel === 'R$ 180', 'Edição do anúncio não pode alterar o preço histórico do pedido.');
  assert(immutableOrder.serviceAvailabilitySchedule.length === 2, 'Edição do anúncio não pode alterar a agenda histórica do pedido.');

  // Verify a demo alias cannot take over a canonical professional's order.
  setUser({ id: 'user_profissional_demo', name: 'Profissional Doke', role: 'professional', initials: 'PD' });
  await assertRejects(Doke.services.orders.accept(order.id), 'Demo alias must not accept a different professional owner order.');
  setUser({ id: clientId, name: 'Cliente Doke', role: 'client', initials: 'CD' });
  assert((await Doke.services.orders.getById(order.id)).status === 'pending', 'Unauthorized accept must preserve pending status.');
  const canonicalProfessionalId = '11111111-1111-4111-8111-111111111111';
  setUser({ id: canonicalProfessionalId, name: 'Profissional Doke', role: 'professional', initials: 'PD' });
  failNextConversation = true;
  await rejects(Doke.services.orders.accept(order.id),
    { code: 'DOKE_ORDER_ACCEPTED_CONVERSATION_PENDING' });
  equal((await Doke.services.orders.getById(order.id)).status, 'accepted', 'O aceite deve sobreviver a uma falha na abertura da conversa.');
  equal(canonicalConversations.size, 0);
  const [accepted, acceptedAgain] = await Promise.all([
    Doke.services.orders.accept(order.id),
    Doke.services.orders.accept(order.id)
  ]);
  assert(accepted.status === 'accepted', 'Profissional vinculado deve aceitar o pedido pela API.');
  equal(acceptedAgain.id, accepted.id);
  const { conversation } = await messagingAuthority.createConversationForOrder({ supabase: fakeSupabaseClient }, currentUser, order.id);
  const replay = await messagingAuthority.createConversationForOrder({ supabase: fakeSupabaseClient }, currentUser, order.id);
  assert(conversation && conversation.orderId === order.id && !conversation.locked, 'Após o aceite a conversa deve pertencer ao pedido.');
  assert(replay.conversation.id === conversation.id && canonicalConversations.size === 1, 'Retentativa deve preservar a única conversa.');

  setUser({ id: '11111111-1111-4111-8111-111111111111', name: 'Profissional Doke', role: 'professional', initials: 'PD' });
  await Doke.services.services.deactivateOwned(service.id);
  assert((await Doke.services.services.list({})).every((item) => item.id !== service.id), 'Serviço inativo não deve permanecer na descoberta pública.');
  const ownerInactive = await Doke.services.services.listByProfessional(currentUser.id, { status: ['inactive'] });
  assert(ownerInactive.some((item) => item.id === service.id), 'Proprietário deve continuar vendo o anúncio inativo.');

  await Doke.services.services.reactivateOwned(service.id);
  assert((await Doke.services.services.list({})).some((item) => item.id === service.id), 'Serviço reativado deve retornar à descoberta pública.');

  await Doke.services.services.archiveOwned(service.id);
  assert((await Doke.services.services.list({})).every((item) => item.id !== service.id), 'Serviço arquivado não deve aparecer publicamente.');
  await assertRejects(
    Doke.services.services.reactivateOwned(service.id),
    'Serviço arquivado não pode ser reativado pela transição atual.'
  );

  setUser({ id: clientId, name: 'Cliente Doke', role: 'client', initials: 'CD' });
  const orderAfterArchive = await Doke.services.orders.getById(order.id);
  assert(orderAfterArchive && orderAfterArchive.status === 'accepted', 'Arquivamento do anúncio não pode apagar ou invalidar pedido existente.');

  console.log('Service -> order integration contract: PASS');
  console.log(JSON.stringify({
    serviceCreated: service.id,
    orderCreated: order.id,
    snapshotImmutable: true,
    conversationUnlockedAfterAcceptance: true,
    inactiveHiddenPublicly: true,
    archivedHiddenPublicly: true,
    unauthorizedEditBlocked: true
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
