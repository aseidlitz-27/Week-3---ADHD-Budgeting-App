import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getFinanceSnapshot } from "@/lib/retrieval/userFinance";
import {
  lexicalSearch,
  semanticSearch,
  hasEmbeddings,
  type KbHit,
} from "@/lib/retrieval/knowledgeBase";
import {
  buildSystemPrompt,
  buildContextBlock,
} from "@/lib/ai/prompt";
import {
  chatComplete,
  embed,
  isGatewayConfigured,
  GatewayNotConfiguredError,
  type ChatMessage,
} from "@/lib/ai/gateway";

// Needs Node (filesystem for optional embeddings; cookie-based Supabase auth).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_MSG_LEN = 2000;
const MAX_HISTORY = 12;

type Incoming = { messages?: { role?: string; content?: string }[] };

export async function POST(request: NextRequest) {
  // 1. Service layer only runs for a signed-in user (RLS needs the session too).
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  }

  // 2. Clean & sanitise the input.
  let body: Incoming;
  try {
    body = (await request.json()) as Incoming;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const history: ChatMessage[] = (body.messages ?? [])
    .filter(
      (m): m is { role: "user" | "assistant"; content: string } =>
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim().length > 0,
    )
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MSG_LEN) }));

  const lastUser = [...history].reverse().find((m) => m.role === "user");
  if (!lastUser) {
    return NextResponse.json({ error: "No question provided." }, { status: 400 });
  }
  const question = lastUser.content;

  if (!isGatewayConfigured()) {
    return NextResponse.json(
      {
        error:
          "The AI gateway isn't set up yet. Add AI_GATEWAY_API_KEY on the server to enable the coach.",
      },
      { status: 503 },
    );
  }

  try {
    // 3. Collect the grounding data (both closed sources, in parallel).
    const [snapshot, kbHits] = await Promise.all([
      getFinanceSnapshot(supabase, question),
      retrieveKnowledge(question),
    ]);

    // 4. Compile the prompt from the retrieved context.
    const messages: ChatMessage[] = [
      { role: "system", content: buildSystemPrompt() },
      { role: "system", content: buildContextBlock(kbHits, snapshot) },
      ...history,
    ];

    // 5. Send to the AI gateway and receive the grounded reply.
    const reply = await chatComplete(messages);

    // 6. Return the reply plus deterministic citations for the UI.
    const sources = kbHits.map((h) => ({ title: h.title, source: h.source }));
    return NextResponse.json({
      reply,
      sources,
      usedPersonalData: snapshot.hasData,
    });
  } catch (err) {
    if (err instanceof GatewayNotConfiguredError) {
      return NextResponse.json(
        { error: "The AI gateway isn't set up yet." },
        { status: 503 },
      );
    }
    console.error("chat route error:", err);
    return NextResponse.json(
      { error: "Something went wrong reaching the coach. Please try again." },
      { status: 500 },
    );
  }
}

/** Semantic retrieval when embeddings are built; otherwise dependency-free lexical. */
async function retrieveKnowledge(question: string): Promise<KbHit[]> {
  if (hasEmbeddings()) {
    try {
      const [queryVec] = await embed([question]);
      if (queryVec) return semanticSearch(queryVec, 4);
    } catch {
      // fall through to lexical on any embedding error
    }
  }
  return lexicalSearch(question, 4);
}
