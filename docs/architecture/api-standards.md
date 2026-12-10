# API Architecture Standards

These standards govern how this app talks to external APIs (and its own API routes).
They are enforced by code review, the ADRs in `docs/adr`, and the CI gate
(`.github/workflows/ci.yml`). See ADR 0012 for the Budget Coach / OpenRouter integration.

## 1. Service layer only
- All calls to external APIs and AI model providers go through **server-side code**
  (`app/api/*` route handlers and `lib/*` server modules). **No external API or model
  provider is ever called from the browser / client components.**
- Modules that hold secrets or call providers use `import "server-only"` so they can never be
  bundled into client code (e.g. `lib/ai/gateway.ts`).

## 2. Secrets
- API keys and provider credentials live **only in environment variables**, never in the repo
  and never in `NEXT_PUBLIC_*` (which ships to the browser).
- `.env.local` is git-ignored; `.env.local.example` documents every variable name with a
  placeholder (no real values). Production values are set in Vercel.

## 3. Authentication & data isolation
- Protected pages and endpoints verify the session via `supabase.auth.getUser()`.
  Unauthenticated requests get a redirect (pages) or **HTTP 401** (API routes).
- Per-user data is enforced by Supabase **Row Level Security** on every table — the API layer
  never bypasses RLS (no service-role key in request paths).

## 4. Grounding & safety (AI endpoints)
- AI features are **Closed-RAG**: the model answers only from approved closed sources, never
  the open internet.
- **Numbers are computed in code**, not by the model. The model phrases grounded results.
- Out-of-scope or unanswerable requests are handled gracefully; the model does not invent
  data, and it informs rather than making decisions for the user.

## 5. Resilience & cost
- External calls handle transient failures (e.g. the AI gateway retries 429/5xx and falls
  through a comma-separated model chain in `AI_CHAT_MODEL`).
- Prefer free tiers; the app must run at **zero monetary cost** for the residency.

## 6. Error handling
- API routes return clear, user-safe messages and never leak internal error details or stack
  traces to the client. Internal errors are logged server-side.

## 7. Decisions are recorded
- Every significant API/architecture decision is written up as an **ADR** in `docs/adr`
  before or with the change.
