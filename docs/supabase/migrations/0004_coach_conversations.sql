-- 0004_coach_conversations.sql
-- Opt-in persistence for the Budget Coach chat.
-- By default a conversation is NOT stored anywhere — it lives only in the
-- browser tab until the person explicitly saves it. Saving writes one row
-- here, keyed by the auth user id, so the saved chat survives logout/login
-- and follows the person to any device they sign in from.
-- One saved conversation per user: a new save replaces the previous one.

create table public.coach_conversations (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  messages   jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Owner-only, same as every other table (see 0002_enable_rls.sql).
alter table public.coach_conversations enable row level security;
create policy "coach_conversations_owner" on public.coach_conversations
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
