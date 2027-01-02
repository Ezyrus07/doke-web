'use strict';

function readEnv(source, key) {
  return source && Object.prototype.hasOwnProperty.call(source, key) ? source[key] : '';
}

function normalizeBoolean(value) {
  if (value === true || value === 'true' || value === '1' || value === 'on') return true;
  if (value === false || value === 'false' || value === '0' || value === 'off') return false;
  return false;
}

function createStagingRuntimeConfig(input) {
  const source = input && typeof input === 'object' ? input : {};
  const env = source.env || (typeof process !== 'undefined' ? process.env : {}) || {};
  const supabaseUrl = source.supabaseUrl || readEnv(env, 'SUPABASE_URL') || readEnv(env, 'DOKE_SUPABASE_URL');
  const anonKey = source.anonKey || readEnv(env, 'SUPABASE_ANON_KEY') || readEnv(env, 'DOKE_SUPABASE_ANON_KEY');
  const serviceApiKey = source.serviceApiKey ||
    source.serviceRoleKey ||
    readEnv(env, 'SUPABASE_SECRET_KEY') ||
    readEnv(env, 'DOKE_SUPABASE_SECRET_KEY') ||
    readEnv(env, 'SUPABASE_SERVICE_ROLE_KEY') ||
    readEnv(env, 'DOKE_SUPABASE_SERVICE_ROLE_KEY');
  const experimentalPreview = readEnv(env, 'DOKE_ENVIRONMENT') === 'staging'
    && readEnv(env, 'VERCEL_ENV') === 'preview'
    && readEnv(env, 'VERCEL_GIT_COMMIT_REF') === 'codex/kontrat-integration-001-experimental-local';
  const enableOrderCreateServiceRole = normalizeBoolean(readEnv(env, 'DOKE_ENABLE_ORDER_CREATE_SERVICE_ROLE'))
    && experimentalPreview;
  const enableOrderDecisionServiceRole = normalizeBoolean(readEnv(env, 'DOKE_ENABLE_ORDER_DECISION_SERVICE_ROLE'))
    && experimentalPreview;
  const enableMessagingServiceRole = normalizeBoolean(readEnv(env, 'DOKE_ENABLE_MESSAGING_SERVICE_ROLE'))
    && experimentalPreview;
  const enableDisputeServiceRole = normalizeBoolean(readEnv(env, 'DOKE_ENABLE_DISPUTE_SERVICE_ROLE'))
    && experimentalPreview;
  const enableServiceRole = !enableDisputeServiceRole &&
    (source.enableServiceRole === true || normalizeBoolean(readEnv(env, 'DOKE_ENABLE_SERVICE_ROLE')));

  return Object.freeze({
    runtime: 'staging',
    supabaseUrl: String(supabaseUrl || '').trim(),
    anonKey: String(anonKey || '').trim(),
    serviceApiKey: String(serviceApiKey || '').trim(),
    serviceRoleKey: String(serviceApiKey || '').trim(),
    enableServiceRole,
    hasUserClientConfig: Boolean(supabaseUrl && anonKey),
    hasServiceClientConfig: Boolean(supabaseUrl && serviceApiKey && enableServiceRole),
    hasOrderCreateServiceClientConfig: Boolean(supabaseUrl && serviceApiKey && enableOrderCreateServiceRole),
    hasOrderDecisionServiceClientConfig: Boolean(supabaseUrl && serviceApiKey && enableOrderDecisionServiceRole),
    hasMessagingServiceClientConfig: Boolean(supabaseUrl && serviceApiKey && enableMessagingServiceRole),
    hasDisputeServiceClientConfig: Boolean(supabaseUrl && serviceApiKey && enableDisputeServiceRole),
    allowNetwork: source.allowNetwork === true || normalizeBoolean(readEnv(env, 'DOKE_ENABLE_STAGING_API'))
  });
}

function assertStagingRuntimeConfig(config) {
  if (!config || !config.allowNetwork) throw runtimeConfigError('Staging API runtime is disabled. Set DOKE_ENABLE_STAGING_API=1 in staging only.');
  if (!config.hasUserClientConfig) throw runtimeConfigError('Supabase URL and anon key are required for staging user-scoped requests.');
  return true;
}

function runtimeConfigError(message) {
  const error = new Error(message);
  error.code = 'DOKE_STAGING_RUNTIME_NOT_CONFIGURED';
  error.status = 503;
  return error;
}

module.exports = Object.freeze({
  createStagingRuntimeConfig,
  assertStagingRuntimeConfig
});
