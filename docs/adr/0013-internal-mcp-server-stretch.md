# ADR 0013 — Internal MCP server exposing the budget coach's tools (Week 8 stretch)

- **Status:** Accepted
- **Date:** 2026-12-10
- **Context:** The Week 8 lesson teaches the Model Context Protocol (MCP). MCP is **not a
  graded deliverable**, so it was scoped as a stretch goal (backlog #12). After integrating
  the Closed-RAG coach into this app (ADR 0012), we wanted to demonstrate the same grounded
  budget data as MCP **tools** an external host (e.g. Claude Desktop) can call — without
  opening a new public, authenticated surface.

## Decision

1. **Build an _internal_ MCP server**, not a public one. It runs **locally** with the
   user's own Supabase credentials and a **session access token**, so Supabase **Row Level
   Security scopes every read to that one user**. There is **no new public endpoint** and
   **no service-role key** — the hard part of a multi-tenant MCP server (public auth) is
   deliberately avoided, which is why #12 was framed as "internal".
2. **Reuse the app's grounding rules.** The server mirrors `lib/retrieval/userFinance.ts`:
   figures are **computed in code** from real rows, never by a model; the same tables,
   columns and safe-to-spend formula are used.
3. **Five read-only tools:** `get_budget_summary`, `get_safe_to_spend`,
   `list_upcoming_bills`, `get_spending_by_category`, `get_recent_transactions`.
4. **Self-contained ESM script** (`mcp/budget-coach-mcp-server.mjs`), stdio transport,
   adding only `@modelcontextprotocol/sdk` (it reuses the already-installed
   `@supabase/supabase-js`). It is a `.mjs` file outside the Next build, so it does **not**
   affect the app's lint / typecheck / build / CI.
5. **Zero monetary cost.** No new paid service; runs locally against the existing Supabase
   free tier.

## Alternatives considered

- **A public `/api/mcp` HTTP endpoint** with its own OAuth — rejected: it reintroduces the
  public-auth complexity we scoped out, for a non-graded stretch.
- **Importing `getFinanceSnapshot` directly** (shared source, no duplication) — rejected for
  now: it would require a TypeScript runtime (`tsx`) and tighter coupling to the app build.
  We accepted a small, clearly-labelled duplication to keep the server a zero-build,
  self-contained script. _Future refactor:_ extract a framework-agnostic finance module both
  the app and this server import.

## Consequences

- **Good:** demonstrates MCP end-to-end (tools/list + tools/call) with real, RLS-safe data;
  no new attack surface; no effect on the app or its CI; no cost.
- **Trade-off:** the finance logic lives in two places (the app's `userFinance.ts` and this
  server) and must be kept in step; this is noted in-file and above.
- **Security:** reads run as the user's token (RLS); no service-role key; credentials come
  from env / host config, never the repo. The access token is short-lived and treated like a
  password. See `mcp/README.md`.
