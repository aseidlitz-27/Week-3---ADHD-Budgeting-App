# ADR 0012 — Agentic Budget Coach via OpenRouter (Closed-RAG), integrated into this app

- **Status:** Accepted
- **Date:** 2026-12-10
- **Context:** Week 8 Coding Challenge ("Integrate Apps Together") requires integrating an
  open API library into this Week 3 repo and building a valuable, ADHD-friendly experience
  around it. We reuse the Closed-RAG budget-coaching chatbot built in Week 7 (originally a
  separate repo) and bring it into this app so there is one product, not two.

## Decision

1. **Integrate into THIS repo**, not a separate one — the chatbot's code (service layer,
   retrieval, prompt, chat UI) is ported into the Week 3 app. A persistent "Budget Coach"
   entry point is added to the dashboard navigation.
2. **OpenRouter is the open API library** (the week's required integration). It is called
   through a **server-only service layer** (`lib/ai/gateway.ts`, `app/api/chat/route.ts`).
   The API key is read from an environment variable and **never reaches the browser or the
   repo**. `import "server-only"` guards the gateway module.
3. **Closed-RAG grounding — two closed sources only:**
   - a curated ADHD-budgeting **knowledge base** (`data/knowledge-base.json`,
     `lib/retrieval/knowledgeBase.ts`), and
   - the signed-in user's **own finance rows** read under **owner-only RLS**
     (`lib/retrieval/userFinance.ts`).
   The model never uses the open internet, and **money figures are computed in code**, not by
   the model. Out-of-scope questions are refused gracefully; the coach never invents figures.
4. **Model-fallback chain:** `AI_CHAT_MODEL` lists several free models tried in order with
   429/5xx fallback, so the coach stays usable on free tiers. **Zero monetary cost**
   (OpenRouter free models, Vercel/Supabase free tiers; no credit card).
5. **Auth:** `/chat` redirects logged-out users to `/login`; `POST /api/chat` returns **401**
   when there is no session. Existing middleware and Supabase auth are reused unchanged.

## Alternatives considered

- **Keep the chatbot as a separate repo/app** — rejected: the homework mandates developing in
  the Week 3 repo, and one integrated product is a better experience.
- **Vercel AI Gateway** (the code's default base URL) — rejected: it requires a credit card
  even for free credit. OpenRouter free models meet the zero-cost constraint.
- **Let the model compute balances/safe-to-spend** — rejected as unsafe; all figures are
  computed deterministically in `userFinance.ts`.
- **Expose an external MCP server** — deferred. An internal MCP server is a stretch goal only
  (see backlog Epic #6); external exposure would add OAuth/token auth and security surface.

## Consequences

- New routes: `app/chat` (UI) and `app/api/chat` (service layer). New modules under `lib/ai`
  and `lib/retrieval`, plus `data/knowledge-base.json`.
- New server-only env vars: `AI_GATEWAY_API_KEY`, `AI_GATEWAY_BASE_URL`, `AI_CHAT_MODEL`,
  optional `AI_APP_URL` — documented in `.env.local.example`, set in Vercel for production.
- The new `/api/chat` endpoint is covered by the Week 8 PenTest (key exposure, prompt
  injection, out-of-scope abuse, cross-user data isolation).
- No database schema change: the coach reads existing tables (`accounts`, `bills`,
  `categories`, `transactions`, `incomes`, `settings`) under the RLS already in place.

## Operational note — token budget for reasoning models (2026-12-12)

The free OpenRouter models in the fallback chain are **reasoning models**: they spend
output tokens "thinking" before emitting the answer in `content`. With too small a
`max_tokens` budget the entire allowance is consumed by hidden reasoning and the model
returns **empty `content`** (`finish_reason: "length"`). When that happened across the
whole chain (and the Gemma fallbacks were simultaneously rate-limited, HTTP 429), the
coach surfaced a generic error that looked like an API-key failure but was not — the key
was valid and unexpired. Fix: `chatComplete` now sends a generous default budget
(1500 tokens) and, on an empty+truncated reply, retries the same model once with a larger
budget before falling through. This is model configuration/tuning, not an architecture
change, so it stays a note here rather than a new ADR.
