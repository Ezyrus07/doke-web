'use strict';

const { listRoutes } = require('../backend/shared/http/route-registry');

const FRONTEND_HOST = 'doke-web-git-codex-kontrat-integration-001-experim-05cf6f-doke1.vercel.app';
const FRONTEND_ORIGIN = 'https://' + FRONTEND_HOST;
const BRANCH = 'codex/kontrat-integration-001-experimental-local';
const UPSTREAM = 'https://kontrat-staging-api-runtime-git-codex-kontrat-inte-98c5d1-doke1.vercel.app';
const LOCAL_ORIGIN = 'http://127.0.0.1:5501';
const MAX_BODY = 1024 * 1024;
const FORWARDED_HEADERS = [
  'authorization', 'content-type', 'x-idempotency-key', 'x-request-id',
  'x-doke-request-issued-at', 'x-doke-request-nonce',
  'x-doke-command-attempt', 'x-doke-command-created-at'
];
// Text conversations only: attachments, removal and order relinking stay closed.
const EXPLICIT_ROUTES = [
  'orders.create', 'orders.accept', 'orders.decline', 'orders.quote', 'orders.approveProposal', 'orders.removeFromList',
  'conversations.createForOrder', 'messages.send', 'messages.markRead',
  'disputes.open', 'disputes.respond', 'disputes.refund', 'disputes.release',
  'notifications.read', 'notifications.dismiss', 'notifications.readAll', 'auditEvents.list'
];
const ALLOWED_ROUTES = listRoutes().filter(route =>
  EXPLICIT_ROUTES.includes(route.name) ||
  (route.method === 'GET' && route.scope !== 'internal_operator' && !route.serviceRoleRequired)
);

function error(res, status, code) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ ok: false, error: { code } }));
}

function matchRoute(method, path) {
  const segments = path.split('/');
  return ALLOWED_ROUTES.some(route => {
    const expected = route.path.split('/');
    return route.method === method && segments.length === expected.length &&
      expected.every((part, i) => part.startsWith(':') ? Boolean(segments[i]) : part === segments[i]);
  });
}

function createGateway({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  return async function stagingGateway(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const headers = req.headers || {};
    if (env.VERCEL_ENV !== 'preview' || env.VERCEL_GIT_COMMIT_REF !== BRANCH ||
        headers.host !== FRONTEND_HOST) return error(res, 404, 'DOKE_GATEWAY_NOT_AVAILABLE');
    const secret = env.DOKE_STAGING_GATEWAY_BYPASS;
    if (typeof secret !== 'string' || !secret.trim()) return error(res, 503, 'DOKE_GATEWAY_NOT_CONFIGURED');
    const method = String(req.method || '').toUpperCase();
    const local = env.DOKE_ENABLE_LOCAL_ORDER_GATEWAY === '1' && headers.origin === LOCAL_ORIGIN;
    const preflight = method === 'OPTIONS';
    const routeMethod = preflight ? String(headers['access-control-request-method'] || '').toUpperCase() : method;
    if (!['GET','POST'].includes(routeMethod) || (preflight && !local)) return error(res, 405, 'DOKE_GATEWAY_METHOD_FORBIDDEN');
    if (!local && ((headers.origin && headers.origin !== FRONTEND_ORIGIN) ||
        (method === 'POST' && headers.origin !== FRONTEND_ORIGIN) ||
        (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin'))) {
      return error(res, 403, 'DOKE_GATEWAY_ORIGIN_FORBIDDEN');
    }
    if (local) {
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Origin', LOCAL_ORIGIN);
    }
    if (!preflight && (typeof headers.authorization !== 'string' || !/^Bearer [^\s,]+$/i.test(headers.authorization))) return error(res, 401, 'DOKE_UNAUTHORIZED');
    let path;
    try {
      const requestUrl = new URL(req.url, FRONTEND_ORIGIN);
      if (requestUrl.pathname !== '/api/staging-gateway') throw new Error();
      const values = requestUrl.searchParams.getAll('path');
      if (values.length !== 1 || [...requestUrl.searchParams.keys()].length !== 1) throw new Error();
      path = values[0];
      const pathname = path.split('?')[0];
      if (!/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(pathname) || path.includes('#')) throw new Error();
      const localRead = routeMethod === 'GET' && /^\/(?:orders|conversations)(?:\/[A-Za-z0-9_-]+)?$/.test(pathname);
      const localCommand = routeMethod === 'POST' && /^(?:\/orders(?:\/[A-Za-z0-9_-]+\/(?:accept|decline|quote|proposal\/approve|remove-from-list|conversation))?|\/conversations\/[A-Za-z0-9_-]+\/(?:messages|read))$/.test(pathname);
      if (local && !localRead && !localCommand) return error(res, 403, 'DOKE_GATEWAY_ROUTE_FORBIDDEN');
      if (!matchRoute(routeMethod, pathname)) return error(res, 403, 'DOKE_GATEWAY_ROUTE_FORBIDDEN');
    } catch {
      return error(res, 400, 'DOKE_GATEWAY_INVALID_PATH');
    }
    if (preflight) {
      const requested = String(headers['access-control-request-headers'] || '').toLowerCase().split(',').map(h => h.trim()).filter(Boolean);
      if (requested.some(h => !FORWARDED_HEADERS.includes(h))) return error(res, 403, 'DOKE_GATEWAY_HEADERS_FORBIDDEN');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', FORWARDED_HEADERS.join(', '));
      res.statusCode = 204;
      return res.end();
    }
    const url = new URL(path, UPSTREAM);
    if (url.origin !== UPSTREAM) return error(res, 400, 'DOKE_GATEWAY_INVALID_PATH');
    const outgoing = { Accept: 'application/json', Origin: FRONTEND_ORIGIN, 'x-vercel-protection-bypass': secret };
    for (const header of FORWARDED_HEADERS) {
      if (typeof headers[header] === 'string') outgoing[header] = headers[header];
    }
    let body;
    if (method === 'POST') {
      if (!/^application\/json(?:\s*;|$)/i.test(String(headers['content-type'] || ''))) {
        return error(res, 415, 'DOKE_GATEWAY_CONTENT_TYPE');
      }
      try {
        const parsed = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
        body = JSON.stringify(parsed);
      } catch {
        return error(res, 400, 'DOKE_GATEWAY_INVALID_BODY');
      }
      if (Buffer.byteLength(body) > MAX_BODY) return error(res, 413, 'DOKE_GATEWAY_BODY_TOO_LARGE');
    }
    try {
      const upstream = await fetchImpl(url.href, {
        method, headers: outgoing, body, redirect: 'manual', signal: AbortSignal.timeout(15000)
      });
      if (upstream.status >= 300 && upstream.status < 400) return error(res, 502, 'DOKE_GATEWAY_UPSTREAM_REDIRECT');
      const contentType = upstream.headers.get('content-type') || '';
      if (upstream.status !== 204 && !/^application\/json(?:\s*;|$)/i.test(contentType)) {
        return error(res, 502, 'DOKE_GATEWAY_UPSTREAM_INVALID_RESPONSE');
      }
      for (const header of ['x-doke-runtime-contract', 'x-doke-runtime-release-fingerprint']) {
        const value = upstream.headers.get(header);
        if (value) res.setHeader(header, value);
      }
      res.statusCode = upstream.status;
      if (upstream.status === 204) return res.end();
      const response = await upstream.text();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(response);
    } catch {
      return error(res, 502, 'DOKE_GATEWAY_UPSTREAM_UNAVAILABLE');
    }
  };
}

module.exports = createGateway();
module.exports.createGateway = createGateway;
