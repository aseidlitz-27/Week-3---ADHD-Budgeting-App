/**
 * Server-only AI Gateway client.
 *
 * This file must never be imported into client code: it reads the gateway API
 * key from a server-only env var and talks to the gateway directly. The gateway
 * is OpenAI-compatible (Vercel AI Gateway by default), so the same code works
 * with any OpenAI-compatible provider just by changing the env vars.
 */

import "server-only";

export class GatewayNotConfiguredError extends Error {
  constructor() {
    super("AI gateway is not configured");
    this.name = "GatewayNotConfiguredError";
  }
}

const BASE_URL = process.env.AI_GATEWAY_BASE_URL || "https://ai-gateway.vercel.sh/v1";
const EMBED_MODEL = process.env.AI_EMBED_MODEL || "openai/text-embedding-3-small";

// AI_CHAT_MODEL may list several models (comma-separated). We try them in order,
// so a rate-limited free model falls back to the next one automatically.
const CHAT_MODELS = (process.env.AI_CHAT_MODEL || "anthropic/claude-3.5-haiku")
  .split(",")
  .map((m) => m.trim())
  .filter(Boolean);

// OpenRouter asks for these (optional) attribution headers; harmless elsewhere.
const EXTRA_HEADERS: Record<string, string> = {
  "HTTP-Referer": process.env.AI_APP_URL || "https://github.com/aseidlitz-27",
  "X-Title": "ADHD Budget Coach",
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function apiKey(): string {
  const key = process.env.AI_GATEWAY_API_KEY;
  if (!key) throw new GatewayNotConfiguredError();
  return key;
}

export function isGatewayConfigured(): boolean {
  return !!process.env.AI_GATEWAY_API_KEY;
}

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/**
 * Call the gateway's chat-completions endpoint and return the reply text.
 * Tries each configured model in turn; on a transient error (429/5xx) it retries
 * with backoff before moving to the next model. This keeps the coach usable on
 * free, rate-limited models.
 */
export async function chatComplete(
  messages: ChatMessage[],
  opts: { temperature?: number; maxTokens?: number } = {},
): Promise<string> {
  const key = apiKey();
  let lastErr = "";

  // Many of OpenRouter's free models are *reasoning* models: they spend output
  // tokens thinking before emitting the answer in `content`. With too small a
  // budget the whole allowance goes to hidden reasoning and `content` comes back
  // empty with finish_reason "length". So we give generous headroom, and if a
  // reply is truncated to empty we retry the same model once with a bigger
  // budget before falling through to the next model.
  const baseBudget = opts.maxTokens ?? 1500;

  for (const model of CHAT_MODELS) {
    let budget = baseBudget;
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(`${BASE_URL}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
          ...EXTRA_HEADERS,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: opts.temperature ?? 0.3,
          max_tokens: budget,
        }),
      });

      if (res.ok) {
        const json = (await res.json()) as {
          choices?: { message?: { content?: string }; finish_reason?: string }[];
        };
        const choice = json.choices?.[0];
        const content = choice?.message?.content?.trim();
        if (content) return content;
        // Empty reply. If it was cut off by the token budget (a reasoning model
        // that never reached its answer), retry once with more room; otherwise
        // move on to the next model.
        lastErr = `empty response from ${model} (finish=${choice?.finish_reason ?? "?"})`;
        if (choice?.finish_reason === "length" && attempt === 0) {
          budget = Math.min(budget * 2, 4000);
          continue;
        }
        break;
      }

      lastErr = `${res.status} on ${model}: ${(await res.text().catch(() => "")).slice(0, 160)}`;
      // Retry same model once on transient limits; otherwise move on.
      if ((res.status === 429 || res.status >= 500) && attempt === 0) {
        await sleep(800);
        continue;
      }
      break;
    }
  }
  throw new Error(`Gateway chat error — all models failed. Last: ${lastErr}`);
}

/** Embed one or more strings. Used to build and query the knowledge base. */
export async function embed(input: string[]): Promise<number[][]> {
  const res = await fetch(`${BASE_URL}/embeddings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey()}`,
    },
    body: JSON.stringify({ model: EMBED_MODEL, input }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Gateway embed error ${res.status}: ${detail.slice(0, 300)}`);
  }
  const json = (await res.json()) as { data?: { embedding: number[] }[] };
  return (json.data ?? []).map((d) => d.embedding);
}
