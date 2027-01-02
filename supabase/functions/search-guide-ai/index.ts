// Guia da busca: descreve o problema, recebe perguntas e o serviço. A chave fica só aqui.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";
import {
  enforceActorRateLimit,
  jsonResponse,
  preflightResponse,
  readJsonObject,
  rejectDisallowedOrigin,
} from "../_shared/http-security.ts";
import { MODEL, respond } from "./guide.mjs";

const FUNCTION_NAME = "search-guide-ai";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return preflightResponse(req);
  const originRejection = rejectDisallowedOrigin(req);
  if (originRejection) return originRejection;
  if (req.method !== "POST") return jsonResponse(req, 405, { error: "METHOD_NOT_ALLOWED" });
  const bodyResult = await readJsonObject(req, 4096);
  if (bodyResult.ok === false) return bodyResult.response;

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const publicKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  const secretKey = Deno.env.get("SUPABASE_SECRET_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !publicKey || !secretKey) return jsonResponse(req, 503, { error: "SERVER_CONFIGURATION_MISSING" });

  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const { data, error } = await createClient(supabaseUrl, publicKey, {
    ...options,
    global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
  }).auth.getUser();
  const serviceClient = createClient(supabaseUrl, secretKey, options);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY") || "";
  const anthropic = apiKey ? new Anthropic({ apiKey, timeout: 12_000, maxRetries: 1 }) : null;

  const result = await respond({
    userId: error ? "" : data?.user?.id || "",
    body: bodyResult.value,
    model: Deno.env.get("SEARCH_GUIDE_MODEL") || MODEL,
    limited: (rule: { actorId: string; action: string; limit: number; windowSeconds: number }) =>
      enforceActorRateLimit({ req, client: serviceClient, functionName: FUNCTION_NAME, ...rule }),
    ask: anthropic ? (request: Anthropic.MessageCreateParamsNonStreaming) => anthropic.messages.create(request) : null,
  });
  return result.refused || jsonResponse(req, result.status, result.body);
});
