'use strict';

const CONVERSATION_SELECT = 'id,order_id,client_id,professional_id,status,last_message_at,created_at,messages(id,conversation_id,sender_id,body,status,created_at,attachments,message_type,metadata)';
const CONVERSATION_BASE_SELECT = 'id,order_id,client_id,professional_id,status,last_message_at,created_at';
const MESSAGE_SELECT = 'id,conversation_id,sender_id,body,status,created_at,attachments,message_type';
const ORDER_SELECT = 'id,client_id,professional_id,status,title,description,created_at,updated_at';

const PUBLIC_CONVERSATION_STATUSES = Object.freeze(['active', 'archived', 'blocked']);
const PUBLIC_MESSAGE_STATUSES = Object.freeze(['sent', 'delivered', 'read', 'removed']);
const OPERATIONAL_MESSAGE_TYPES = new Set([
  'dispute_decision', 'completion_contest', 'completion_contest_response',
  'completion_contest_closed', 'completion_request', 'extra_charge'
]);
const ATTACHMENT_BUCKET = 'transaction-attachments';
const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
const ATTACHMENT_MAX_PER_MESSAGE = 4;
const ATTACHMENT_TYPE_BY_EXTENSION = Object.freeze({
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  webm: 'audio/webm',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  mp3: 'audio/mpeg'
});
const ATTACHMENT_AUDIO_MAX_SECONDS = 600;
const CONVERSATION_ELIGIBLE_ORDER_STATUSES = Object.freeze(['accepted', 'quoted', 'in_progress', 'completed']);

function isInternal(actor) {
  const role = String(actor && actor.role || '').toLowerCase();
  return role === 'support' || role === 'admin' || role === 'moderator';
}

function requireSupabase(context) {
  if (!context || !context.supabase || typeof context.supabase.from !== 'function') {
    throw unavailable('Supabase user client is required for messaging runtime handlers.');
  }
  return context.supabase;
}

function chooseMessagingSupabase(context, actor) {
  if (isInternal(actor)) {
    if (context && context.serviceSupabase && typeof context.serviceSupabase.from === 'function') {
      return context.serviceSupabase;
    }
    throw unavailable('Internal messaging operations require a configured server-side service-role client.');
  }
  return requireSupabase(context);
}

function requireActor(actor) {
  if (!actor || !actor.id) throw unauthorized();
  return actor;
}

function normalizeConversation(row) {
  const source = row || {};
  const messages = Array.isArray(source.messages) ? source.messages : [];
  const normalizedMessages = messages
    .map((message) => normalizeMessage(message, source))
    .sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
  const lastMessage = normalizedMessages[normalizedMessages.length - 1] || null;
  const createdAt = source.created_at || source.createdAt || '';
  const lastMessageAt = [source.last_message_at || source.lastMessageAt, lastMessage?.createdAt]
    .filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0] || '';

  return Object.freeze({
    id: source.id || '',
    orderId: source.order_id || source.orderId || '',
    clientId: source.client_id || source.clientId || '',
    professionalId: source.professional_id || source.professionalId || '',
    participants: [source.client_id || source.clientId, source.professional_id || source.professionalId].filter(Boolean),
    status: source.status || 'active',
    backendStatus: source.status || 'active',
    unread: 0,
    unreadCount: 0,
    lastMessage: lastMessage ? lastMessage.text || lastMessage.body : '',
    lastMessageAt,
    updatedAt: lastMessageAt || createdAt,
    createdAt,
    messages: normalizedMessages
  });
}

function normalizeMessage(row, conversation) {
  const source = row || {};
  const removed = source.status === 'removed';
  // Só referência ao arquivo guardado: qualquer outro campo (como um link pronto) é descartado.
  const attachments = removed || !Array.isArray(source.attachments) ? [] : source.attachments
    .filter((item) => item && typeof item === 'object' && typeof item.path === 'string' && item.path)
    .slice(0, ATTACHMENT_MAX_PER_MESSAGE)
    .map((item) => {
      const safe = {
        bucket: ATTACHMENT_BUCKET,
        path: item.path,
        name: sanitizeAttachmentName(item.name, 'anexo'),
        type: String(item.type || ''),
        size: Number(item.size) || 0
      };
      const duration = sanitizeAudioDuration(item.duration);
      if (duration) safe.duration = duration;
      return safe;
    });
  const derivedType = attachments.length
    ? (attachments.every((item) => String(item && item.type || '').startsWith('image/')) ? 'image'
      : attachments.every((item) => String(item && item.type || '').startsWith('audio/')) ? 'audio' : 'attachment')
    : 'text';
  const conversationId = source.conversation_id || source.conversationId || conversation && (conversation.id || conversation.conversation_id) || '';
  const operationalType = !removed && OPERATIONAL_MESSAGE_TYPES.has(source.message_type)
    ? source.message_type : '';
  // The proposal rejection command is the writer of budgetId on text messages.
  // The database reserves metadata for server writes.
  const proposalRejected = !removed && source.message_type === 'text'
    && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(source.metadata?.budgetId || '');
  return Object.freeze({
    id: source.id || '',
    conversationId,
    senderId: source.sender_id || source.senderId || '',
    body: source.body || source.text || '',
    text: source.text || source.body || '',
    type: operationalType || (proposalRejected ? 'proposal_rejected' : source.type || derivedType),
    ...(proposalRejected ? { rejectedBudgetId: source.metadata.budgetId } : {}),
    ...(operationalType === 'dispute_decision' ? { resolution: String(source.metadata?.resolution || '') } : {}),
    status: source.status || 'sent',
    read: source.status === 'read' || source.read === true,
    createdAt: source.created_at || source.createdAt || '',
    attachments
  });
}

async function listConversations(context, actor) {
  const safeActor = requireActor(actor);
  const supabase = chooseMessagingSupabase(context, safeActor);
  let query = supabase.from('conversations').select(CONVERSATION_SELECT);

  // Vale quem participa, seja qual for o tipo da conta: prestador que aluga ou compra é o "cliente" da conversa.
  if (!isInternal(safeActor)) query = query.or(`client_id.eq.${safeActor.id},professional_id.eq.${safeActor.id}`);

  const orderId = sanitizeNullableUuid(context.query && (context.query.orderId || context.query.order_id));
  if (orderId) query = query.eq('order_id', orderId);

  const status = normalizeOptionalConversationStatus(context.query && context.query.status);
  if (status) query = query.eq('status', status);

  if (typeof query.order === 'function') query = query.order('last_message_at', { ascending: false, nullsFirst: false });
  const limit = readLimit(context.query && context.query.limit);
  if (limit && typeof query.limit === 'function') query = query.limit(limit);

  const response = await query;
  if (response && response.error) throw response.error;
  const rows = Array.isArray(response && response.data) ? response.data : [];
  const conversations = rows.map(normalizeConversation).sort((a, b) =>
    (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0) || a.id.localeCompare(b.id));
  return { conversations, count: rows.length };
}

async function getConversation(context, actor, conversationId) {
  const supabase = chooseMessagingSupabase(context, actor);
  const row = await readConversationRow(supabase, conversationId);
  assertConversationAccess(row, actor);
  return { conversation: normalizeConversation(row) };
}

async function createConversationForOrder(context, actor, orderId) {
  const safeActor = requireActor(actor);
  const supabase = chooseMessagingSupabase(context, safeActor);
  const order = await readOrderRow(supabase, orderId);
  assertOrderAccess(order, safeActor);

  if (!order.professional_id) throw badRequest('Order must have an assigned professional before creating a conversation.');
  const pendingAcceptance = order.status === 'requested';
  if (!pendingAcceptance && !CONVERSATION_ELIGIBLE_ORDER_STATUSES.includes(String(order.status || '').trim().toLowerCase())) {
    const error = conflict('Conversation becomes available after the professional accepts the order.');
    error.code = 'DOKE_CONVERSATION_ORDER_NOT_ACCEPTED';
    throw error;
  }

  const existing = await readConversationByOrderId(supabase, order.id).catch(() => null);
  if (existing) return { conversation: normalizeConversation(existing), status: 'existing' };

  const now = context.now || new Date().toISOString();
  const payload = {
    order_id: order.id,
    client_id: order.client_id,
    professional_id: order.professional_id,
    status: 'active',
    last_message_at: now
  };

  const response = await supabase
    .from('conversations')
    .insert(payload)
    .select(CONVERSATION_SELECT)
    .maybeSingle();
  if (response && response.error && response.error.code === '23505') {
    const concurrent = await readConversationByOrderId(supabase, order.id);
    if (concurrent) return { conversation: normalizeConversation(concurrent), status: 'existing' };
  }
  if (response && response.error) throw response.error;
  const conversation = response && response.data;

  const initialMessage = sanitizeText(context.body && (context.body.message || context.body.initialMessage || context.body.body || context.body.text), 1200);
  if (initialMessage && !pendingAcceptance) {
    await insertMessage(supabase, conversation.id, safeActor.id, initialMessage, 'sent').catch(() => null);
  }

  const fullConversation = await readConversationRow(supabase, conversation && conversation.id).catch(() => conversation);
  return { conversation: normalizeConversation(fullConversation), status: 'created' };
}

async function updateConversationOrder(context, actor, conversationId) {
  const safeActor = requireActor(actor);
  const supabase = chooseMessagingSupabase(context, safeActor);
  const conversation = await readConversationRow(supabase, conversationId);
  assertConversationAccess(conversation, safeActor);

  const body = context.body || {};
  const payload = {};
  const nextOrderId = sanitizeNullableUuid(body.orderId || body.order_id || body.order && body.order.id);
  const nextStatus = normalizeOptionalConversationStatus(body.status || body.conversationStatus);

  if (nextOrderId) {
    const order = await readOrderRow(supabase, nextOrderId);
    assertOrderAccess(order, safeActor);
    if (order.client_id !== conversation.client_id || order.professional_id !== conversation.professional_id) {
      throw forbidden('Order participants do not match the current conversation.');
    }
    payload.order_id = order.id;
  }

  if (nextStatus) payload.status = nextStatus;
  if (body.touch === true || body.touchLastMessageAt === true) payload.last_message_at = context.now || new Date().toISOString();

  if (Object.keys(payload).length === 0) return { conversation: normalizeConversation(conversation), status: 'unchanged' };

  const response = await supabase
    .from('conversations')
    .update(payload)
    .eq('id', conversation.id)
    .select(CONVERSATION_SELECT)
    .maybeSingle();
  if (response && response.error) throw response.error;
  return { conversation: normalizeConversation(response && response.data), status: 'updated' };
}

async function sendMessage(context, actor, conversationId) {
  const safeActor = requireActor(actor);
  const supabase = chooseMessagingSupabase(context, safeActor);
  const conversation = await readConversationRow(supabase, conversationId);
  assertConversationAccess(conversation, safeActor);

  if (conversation.order_id) {
    const order = await readOrderRow(supabase, conversation.order_id);
    if (order.status === 'draft' || order.status === 'requested') {
      const error = conflict('A conversa será liberada quando o profissional aceitar o pedido.');
      error.code = 'DOKE_CONVERSATION_ORDER_NOT_ACCEPTED';
      throw error;
    }
    // A equipe ainda escreve num pedido encerrado; quem participou só consulta.
    if (order.status === 'cancelled' && !isInternal(safeActor)) {
      const error = conflict('Este pedido foi encerrado. A conversa fica aqui para consulta.');
      error.code = 'DOKE_CONVERSATION_ORDER_CLOSED';
      throw error;
    }
  }

  const body = context.body || {};
  const text = sanitizeText(body.body || body.text || body.message, 4000);
  const attachments = await verifyMessageAttachments(supabase, conversation, safeActor, body.attachments);
  if (!text && !attachments.length) throw badRequest('Message body is required.');

  const message = await insertMessage(supabase, conversation.id, safeActor.id, text, 'sent', attachments);
  await supabase
    .from('conversations')
    .update({ last_message_at: message.created_at || context.now || new Date().toISOString() })
    .eq('id', conversation.id);

  return {
    message: normalizeMessage(message, conversation),
    conversationId: conversation.id,
    status: 'sent'
  };
}

async function removeMessage(context, actor, conversationId) {
  const safeActor = requireActor(actor);
  const supabase = chooseMessagingSupabase(context, safeActor);
  const conversation = await readConversationRow(supabase, conversationId);
  assertConversationAccess(conversation, safeActor);
  const messageId = sanitizeNullableUuid(context.body && (context.body.messageId || context.body.id));
  if (!messageId) throw badRequest('Message id is required.');
  const messageResponse = await supabase.from('messages').select(MESSAGE_SELECT).eq('id', messageId).eq('conversation_id', conversation.id).maybeSingle();
  if (messageResponse && messageResponse.error) throw messageResponse.error;
  const message = messageResponse && messageResponse.data;
  if (!message) throw notFound('Message not found.');
  if (!isInternal(safeActor) && message.sender_id !== safeActor.id) throw forbidden('Only the sender can remove this message.');
  if (message.status === 'removed') return { ok: true, messageId, conversationId: conversation.id, status: 'removed', alreadyRemoved: true };
  const response = await supabase.from('messages').update({ status: 'removed', body: '' }).eq('id', messageId).eq('conversation_id', conversation.id).select(MESSAGE_SELECT).maybeSingle();
  if (response && response.error) throw response.error;
  return { ok: true, message: normalizeMessage(response && response.data, conversation), messageId, conversationId: conversation.id, status: 'removed', alreadyRemoved: false };
}

async function markConversationRead(context, actor, conversationId) {
  const safeActor = requireActor(actor);
  const supabase = chooseMessagingSupabase(context, safeActor);
  const conversation = await readConversationRow(supabase, conversationId);
  assertConversationAccess(conversation, safeActor);

  let query = supabase
    .from('messages')
    .update({ status: 'read' })
    .eq('conversation_id', conversation.id);
  if (typeof query.neq !== 'function') throw unavailable('Messaging read filter is not available.');
  query = query.neq('sender_id', safeActor.id).neq('status', 'removed');
  const response = await query;
  if (response && response.error) throw response.error;

  return {
    ok: true,
    conversationId: conversation.id,
    status: 'read'
  };
}

async function readConversationRow(supabase, conversationId) {
  const id = sanitizeNullableUuid(conversationId);
  if (!id) throw badRequest('Conversation id is required.');
  const response = await supabase
    .from('conversations')
    .select(CONVERSATION_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (response && response.error) throw response.error;
  if (!response || !response.data) throw notFound('Conversation not found.');
  return response.data;
}

async function readConversationByOrderId(supabase, orderId) {
  const response = await supabase
    .from('conversations')
    .select(CONVERSATION_SELECT)
    .eq('order_id', orderId)
    .maybeSingle();
  if (response && response.error) throw response.error;
  if (!response || !response.data) return null;
  return response.data;
}

async function readOrderRow(supabase, orderId) {
  const id = sanitizeNullableUuid(orderId);
  if (!id) throw badRequest('Order id is required.');
  const response = await supabase
    .from('orders')
    .select(ORDER_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (response && response.error) throw response.error;
  if (!response || !response.data) throw notFound('Order not found.');
  return response.data;
}

async function insertMessage(supabase, conversationId, senderId, body, status, attachments) {
  const messageStatus = normalizeMessageStatus(status || 'sent');
  const payload = {
    conversation_id: conversationId,
    sender_id: senderId,
    body: sanitizeText(body, 4000),
    status: messageStatus
  };
  if (Array.isArray(attachments) && attachments.length) payload.attachments = attachments;
  const response = await supabase
    .from('messages')
    .insert(payload)
    .select(MESSAGE_SELECT)
    .maybeSingle();
  if (response && response.error) throw response.error;
  return response && response.data;
}

function sanitizeAudioDuration(value) {
  const seconds = Math.round(Number(value));
  return Number.isFinite(seconds) && seconds > 0 && seconds <= ATTACHMENT_AUDIO_MAX_SECONDS ? seconds : 0;
}

function sanitizeAttachmentName(value, fallback) {
  const name = String(value || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/]/g, '_')
    .trim()
    .slice(0, 120);
  return name || fallback;
}

// Anexos chegam como referência a um arquivo que o próprio remetente já enviou ao
// armazenamento privado. O servidor só aceita o caminho esperado da conversa e do
// remetente e confere no armazenamento o tipo e o tamanho reais; o que o navegador
// declara não vale. Sem como conferir, a mensagem é recusada.
async function verifyMessageAttachments(supabase, conversation, actor, rawAttachments) {
  if (rawAttachments === undefined || rawAttachments === null) return [];
  if (!Array.isArray(rawAttachments)) throw badRequest('Attachments must be a list.');
  if (!rawAttachments.length) return [];
  if (rawAttachments.length > ATTACHMENT_MAX_PER_MESSAGE) throw badRequest('Too many attachments in one message.');

  const folder = 'conversations/' + conversation.id + '/' + actor.id;
  const pathPattern = new RegExp('^' + folder + '/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\\.(jpg|png|webp|gif|pdf|webm|m4a|ogg|mp3)$', 'i');
  const storage = supabase && supabase.storage && typeof supabase.storage.from === 'function'
    ? supabase.storage.from(ATTACHMENT_BUCKET)
    : null;
  if (!storage || typeof storage.list !== 'function') {
    const error = new Error('Attachment verification is unavailable.');
    error.statusCode = 503;
    error.code = 'DOKE_ATTACHMENT_VERIFICATION_UNAVAILABLE';
    throw error;
  }

  const seen = new Set();
  const verified = [];
  const audioCount = rawAttachments.filter((raw) => /\.(webm|m4a|ogg|mp3)$/i.test(String(raw && raw.path || ''))).length;
  if (audioCount && rawAttachments.length !== 1) throw badRequest('An audio message carries a single file.');
  for (const raw of rawAttachments) {
    const path = String(raw && raw.path || '');
    const match = pathPattern.exec(path);
    if (!match) throw badRequest('Attachment path is not allowed.');
    if (seen.has(path)) throw badRequest('Attachment listed twice.');
    seen.add(path);
    const fileName = path.slice(folder.length + 1);
    const expectedType = ATTACHMENT_TYPE_BY_EXTENSION[match[2].toLowerCase()];

    const listing = await storage.list(folder, { limit: 100, search: fileName });
    if (listing && listing.error) throw listing.error;
    const object = (Array.isArray(listing && listing.data) ? listing.data : []).find((item) => item && item.name === fileName);
    if (!object) throw badRequest('Attachment file was not found.');
    const metadata = object.metadata || {};
    const size = Number(metadata.size);
    const mimetype = String(metadata.mimetype || '').toLowerCase();
    if (!Number.isFinite(size) || size <= 0 || size > ATTACHMENT_MAX_BYTES) throw badRequest('Attachment size is not allowed.');
    if (mimetype !== expectedType) throw badRequest('Attachment type is not allowed.');

    const entry = {
      bucket: ATTACHMENT_BUCKET,
      path,
      name: sanitizeAttachmentName(raw.name, 'anexo.' + match[2].toLowerCase()),
      type: mimetype,
      size
    };
    const duration = mimetype.startsWith('audio/') ? sanitizeAudioDuration(raw.duration) : 0;
    if (duration) entry.duration = duration;
    verified.push(entry);
  }
  return verified;
}

function assertConversationAccess(conversation, actor) {
  const safeActor = requireActor(actor);
  if (isInternal(safeActor)) return true;
  // Quem participa fala, seja qual for o tipo da conta: profissional também compra.
  if (conversation.client_id === safeActor.id || conversation.professional_id === safeActor.id) return true;
  throw forbidden('Conversation is outside the current user scope.');
}

function assertOrderAccess(order, actor) {
  const safeActor = requireActor(actor);
  if (isInternal(safeActor)) return true;
  if (safeActor.role === 'client' && order.client_id === safeActor.id) return true;
  if (safeActor.role === 'professional' && order.professional_id === safeActor.id) return true;
  throw forbidden('Order is outside the current user scope.');
}

function normalizeOptionalConversationStatus(value) {
  const text = String(value || '').trim().toLowerCase();
  if (!text) return '';
  if (!PUBLIC_CONVERSATION_STATUSES.includes(text)) throw badRequest(`Invalid conversation status: ${value || ''}`);
  return text;
}

function normalizeMessageStatus(value) {
  const text = String(value || 'sent').trim().toLowerCase() || 'sent';
  if (!PUBLIC_MESSAGE_STATUSES.includes(text)) throw badRequest(`Invalid message status: ${value || ''}`);
  return text;
}

function sanitizeText(value, maxLength) {
  const text = String(value || '').trim();
  const limit = Number(maxLength) || 500;
  return text.length > limit ? text.slice(0, limit) : text;
}

function sanitizeNullableUuid(value) {
  const text = String(value || '').trim();
  return text || '';
}

function readLimit(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return 50;
  return Math.min(Math.round(parsed), 100);
}

function badRequest(message) {
  const error = new Error(message || 'Invalid request.');
  error.code = 'DOKE_BAD_REQUEST';
  error.status = 400;
  return error;
}

function unauthorized(message) {
  const error = new Error(message || 'Authentication required.');
  error.code = 'DOKE_UNAUTHORIZED';
  error.status = 401;
  return error;
}

function forbidden(message) {
  const error = new Error(message || 'Forbidden.');
  error.code = 'DOKE_FORBIDDEN';
  error.status = 403;
  return error;
}

function notFound(message) {
  const error = new Error(message || 'Not found.');
  error.code = 'DOKE_NOT_FOUND';
  error.status = 404;
  return error;
}

function conflict(message) {
  const error = new Error(message || 'Conflict.');
  error.code = 'DOKE_CONFLICT';
  error.status = 409;
  return error;
}

function unavailable(message) {
  const error = new Error(message || 'Runtime dependency unavailable.');
  error.code = 'DOKE_RUNTIME_DEPENDENCY_UNAVAILABLE';
  error.status = 503;
  return error;
}

module.exports = Object.freeze({
  PUBLIC_CONVERSATION_STATUSES,
  PUBLIC_MESSAGE_STATUSES,
  normalizeConversation,
  normalizeMessage,
  listConversations,
  getConversation,
  createConversationForOrder,
  updateConversationOrder,
  sendMessage,
  removeMessage,
  markConversationRead,
  assertConversationAccess,
  assertOrderAccess
});
