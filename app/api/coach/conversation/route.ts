import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Cookie-based Supabase auth needs Node; never cache a per-user conversation.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_MESSAGES = 50;
const MAX_CONTENT_LEN = 4000;

type StoredMsg = {
  role: "user" | "assistant";
  content: string;
  sources?: { title: string; source: string }[];
  usedPersonalData?: boolean;
};

/** Keep only the fields we render, so nothing unexpected is persisted. */
function sanitise(raw: unknown): StoredMsg[] {
  if (!Array.isArray(raw)) return [];
  const clean: StoredMsg[] = [];
  for (const m of raw) {
    if (!m || typeof m !== "object") continue;
    const role = (m as { role?: unknown }).role;
    const content = (m as { content?: unknown }).content;
    if (role !== "user" && role !== "assistant") continue;
    if (typeof content !== "string") continue;
    const msg: StoredMsg = { role, content: content.slice(0, MAX_CONTENT_LEN) };

    const sources = (m as { sources?: unknown }).sources;
    if (Array.isArray(sources)) {
      msg.sources = sources
        .filter((s) => s && typeof s === "object")
        .map((s) => ({
          title: String((s as { title?: unknown }).title ?? ""),
          source: String((s as { source?: unknown }).source ?? ""),
        }))
        .slice(0, 12);
    }
    if ((m as { usedPersonalData?: unknown }).usedPersonalData === true) {
      msg.usedPersonalData = true;
    }
    clean.push(msg);
  }
  return clean.slice(-MAX_MESSAGES);
}

async function requireUser() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

/** Load this user's saved conversation, if any. */
export async function GET() {
  const { supabase, user } = await requireUser();
  if (!user) {
    return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("coach_conversations")
    .select("messages, updated_at")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "Couldn't load your saved chat." }, { status: 500 });
  }

  return NextResponse.json({
    messages: data?.messages ?? null,
    savedAt: data?.updated_at ?? null,
  });
}

/** Save (replace) this user's conversation. One slot per user. */
export async function POST(request: NextRequest) {
  const { supabase, user } = await requireUser();
  if (!user) {
    return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  }

  let body: { messages?: unknown };
  try {
    body = (await request.json()) as { messages?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const messages = sanitise(body.messages);
  if (messages.length === 0) {
    return NextResponse.json({ error: "There's no conversation to save yet." }, { status: 400 });
  }

  const now = new Date().toISOString();
  const { error } = await supabase
    .from("coach_conversations")
    .upsert(
      { user_id: user.id, messages, updated_at: now },
      { onConflict: "user_id" },
    );

  if (error) {
    return NextResponse.json({ error: "Couldn't save your chat. Please try again." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, savedAt: now });
}

/** Forget this user's saved conversation. */
export async function DELETE() {
  const { supabase, user } = await requireUser();
  if (!user) {
    return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  }

  const { error } = await supabase
    .from("coach_conversations")
    .delete()
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: "Couldn't remove your saved chat." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
