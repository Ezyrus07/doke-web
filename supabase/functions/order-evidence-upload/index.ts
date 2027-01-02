import { createClient } from "@supabase/supabase-js";
import {
  enforceActorRateLimit,
  jsonResponse,
  preflightResponse,
  rejectDisallowedOrigin,
} from "../_shared/http-security.ts";
import {
  projectRefFromUrl,
  STAGING_PROJECT_REF,
} from "../staging-finance-sandbox/operations.mjs";
import { MAX_EVIDENCE_BYTES, normalizeEvidence } from "./image.ts";

const functionName = "order-evidence-upload";
const bucketName = "order-evidence-verified";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function readEvidence(req: Request) {
  if (Number(req.headers.get("content-length")) > MAX_EVIDENCE_BYTES) {
    throw new RangeError();
  }
  const reader = req.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_EVIDENCE_BYTES) {
        await reader.cancel().catch(() => {});
        throw new RangeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function permittedProject(url: string) {
  if (projectRefFromUrl(url) === STAGING_PROJECT_REF) return true;
  if (Deno.env.get("DOKE_ALLOW_LOCAL_EVIDENCE_UPLOAD") !== "true") return false;
  try {
    const target = new URL(url);
    return target.protocol === "http:" &&
      ["127.0.0.1", "localhost", "[::1]"].includes(target.hostname);
  } catch {
    return false;
  }
}

const localMode = Deno.env.get("DOKE_ALLOW_LOCAL_EVIDENCE_UPLOAD") === "true";
Deno.serve({ hostname: localMode ? "127.0.0.1" : "0.0.0.0" }, async (req) => {
  if (req.method === "OPTIONS") return preflightResponse(req);
  const forbiddenOrigin = rejectDisallowedOrigin(req);
  if (forbiddenOrigin) return forbiddenOrigin;
  if (req.method !== "POST") {
    return jsonResponse(req, 405, { error: "METHOD_NOT_ALLOWED" });
  }

  const url = Deno.env.get("SUPABASE_URL") || "";
  const publicKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ||
    Deno.env.get("SUPABASE_ANON_KEY");
  const secretKey = Deno.env.get("SUPABASE_SECRET_KEY") ||
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !publicKey || !secretKey) {
    return jsonResponse(req, 503, { error: "SERVER_CONFIGURATION_MISSING" });
  }
  if (!permittedProject(url)) {
    return jsonResponse(req, 403, { error: "EVIDENCE_UPLOAD_DISABLED" });
  }

  const orderId = new URL(req.url).searchParams.get("orderId")?.toLowerCase() ||
    "";
  if (!uuid.test(orderId)) {
    return jsonResponse(req, 400, { error: "EVIDENCE_ORDER_REQUIRED" });
  }

  const auth = { persistSession: false, autoRefreshToken: false };
  const authenticated = createClient(url, publicKey, {
    auth,
    global: {
      headers: { Authorization: req.headers.get("Authorization") || "" },
    },
  });
  const { data: { user }, error: authError } = await authenticated.auth
    .getUser();
  if (authError || !user) {
    return jsonResponse(req, 401, { error: "EVIDENCE_AUTH_REQUIRED" });
  }

  // Read with the caller's RLS before granting any server-side write.
  const { data: order, error: orderError } = await authenticated.from("orders")
    .select("client_id,professional_id,status").eq("id", orderId).maybeSingle();
  if (orderError) {
    return jsonResponse(req, 503, { error: "EVIDENCE_ORDER_UNAVAILABLE" });
  }
  const eligible =
    (order?.client_id === user.id && order.status === "in_progress") ||
    (order?.professional_id === user.id && order.status === "disputed");
  if (!eligible) {
    return jsonResponse(req, 403, { error: "EVIDENCE_UPLOAD_FORBIDDEN" });
  }

  const service = createClient(url, secretKey, { auth });
  const rateLimit = await enforceActorRateLimit({
    req,
    client: service,
    functionName,
    actorId: user.id,
    action: "upload",
    limit: 12,
    windowSeconds: 60,
  });
  if (rateLimit) return rateLimit;

  try {
    const bytes = await readEvidence(req);
    const image = await normalizeEvidence(bytes);
    const fingerprint = new Uint8Array(
      await crypto.subtle.digest("SHA-256", bytes),
    );
    const token = Array.from(
      fingerprint,
      (byte) => byte.toString(16).padStart(2, "0"),
    ).join("");
    const { data: path, error: reservationError } = await service.rpc("reserve_service_evidence_draft", {
      p_order_id: orderId,
      p_actor_id: user.id,
      p_fingerprint: token,
      p_extension: image.extension,
    });
    if (reservationError?.message === "DOKE_EVIDENCE_DRAFT_LIMIT") {
      return jsonResponse(req, 409, { error: "EVIDENCE_DRAFT_LIMIT" });
    }
    if (reservationError?.code === "42501") {
      return jsonResponse(req, 403, { error: "EVIDENCE_UPLOAD_FORBIDDEN" });
    }
    if (reservationError || typeof path !== "string") {
      return jsonResponse(req, 503, { error: "EVIDENCE_STORAGE_UNAVAILABLE" });
    }
    const bucket = service.storage.from(bucketName);
    const { error } = await bucket.upload(path, image.bytes, {
      contentType: image.contentType,
      upsert: false,
    });
    if (error) {
      // Retries of the same bytes converge on the same immutable server-written object.
      const existing = await bucket.exists(path);
      if (existing.error || !existing.data) {
        return jsonResponse(req, 503, {
          error: "EVIDENCE_STORAGE_UNAVAILABLE",
        });
      }
    }
    return jsonResponse(req, 200, { path });
  } catch (error) {
    if (error instanceof RangeError) {
      return jsonResponse(req, 413, { error: "EVIDENCE_TOO_LARGE" });
    }
    if (error instanceof TypeError && error.message === "EVIDENCE_INVALID") {
      return jsonResponse(req, 422, { error: "EVIDENCE_INVALID" });
    }
    return jsonResponse(req, 503, { error: "EVIDENCE_UPLOAD_UNAVAILABLE" });
  }
});
