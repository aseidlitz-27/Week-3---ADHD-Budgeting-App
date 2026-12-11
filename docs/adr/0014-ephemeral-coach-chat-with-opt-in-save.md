# ADR 0014 — Budget Coach chat is ephemeral by default, with opt-in save to the account

- **Status:** Accepted
- **Date:** 2026-12-11
- **Context:** The Budget Coach (ADR 0012) previously **auto-saved** every message to the
  browser's `localStorage` and tried to clear it on sign-out. On a server-side sign-out the
  client `SIGNED_OUT` listener often never fires, so an old conversation reappeared on the
  next login — the chat "remembered" things the user hadn't chosen to keep. The user asked
  for the opposite default: **a fresh chat each login**, with an explicit control to keep a
  conversation only when they decide to. The pentest (Week 6/8) also flagged the
  localStorage copy on a shared device as a Low-severity privacy concern.

## Decision

1. **Ephemeral by default.** The conversation lives only in component state for the current
   session. Nothing is written to storage automatically — no `localStorage` auto-save. Logging
   out and back in starts a clean chat unless the user explicitly saved one.
2. **Opt-in save to the user's account (not the browser).** A **"Save chat"** call-to-action
   in the chat toolbar opens a **confirmation dialog**; only on confirm is the conversation
   persisted. It is stored **server-side in Supabase**, so a saved chat **survives logout/login
   and follows the user to any device** — chosen over a device-local `localStorage` save.
3. **One saved conversation per user.** New table `public.coach_conversations`
   (`docs/supabase/migrations/0004_coach_conversations.sql`): `user_id` primary key →
   `auth.users`, `messages jsonb`, timestamps. A new save **replaces** the previous one
   (upsert on `user_id`). A multi-chat history is out of scope for now.
4. **Owner-only RLS**, identical to every other table (ADR 0003 / migration 0002):
   `auth.uid() = user_id` for all operations. The save/load/forget API
   (`app/api/coach/conversation/route.ts`, `GET`/`POST`/`DELETE`) runs under the user's
   session and returns **401** when logged out. Input is sanitised and capped (≤ 50 messages,
   content ≤ 4000 chars, only the fields we render).
5. **User stays in control.** On load, a previously saved chat is restored from the account.
   A **"Forget saved chat"** control (with confirmation) deletes it. The row cascades on
   account deletion, so the existing export/delete-my-data flow (ADR 0009) still covers it.
6. **Legacy cleanup.** On mount and on sign-out we scrub the old `adhd-budget-coach-conversation`
   `localStorage` key so no pre-existing device copy lingers.

## Alternatives considered

- **Device-local save (`localStorage`, opt-in).** Smaller change, no migration, but a saved
  chat would not follow the user across devices and would be exposed on a shared device.
  Rejected per the user's choice to save to the account.
- **Keep auto-save, just fix sign-out clearing.** Rejected: the user wants ephemeral by
  default, not "saved then cleared."
- **Multiple named saved chats.** Deferred — the request was to save "the chat" (singular);
  a single slot keeps the schema and UI simple and is easy to extend later.

## Consequences

- A conversation is kept only by deliberate action, matching the "carry the load, don't
  demand discipline" principle without silently hoarding personal financial talk.
- One new table + API route; owner-only RLS keeps the two-account isolation guarantee.
- Cross-surface in-session sync (floating widget ↔ full page) is no longer automatic via
  `localStorage`; each surface restores the last **saved** chat. Acceptable: unsaved text
  stays where it was typed.
