import fs from "node:fs";
import path from "node:path";
import kb from "@/data/knowledge-base.json";

/**
 * Knowledge-base retrieval for the Closed-RAG coach.
 *
 * Two modes:
 *  - Lexical (default): dependency-free term-overlap scoring. Works with no API
 *    key and no precomputed vectors — good enough for a small curated KB.
 *  - Semantic (optional upgrade): if `data/knowledge-base.embeddings.json` exists
 *    (built by `npm run kb:embed`), the caller can pass a query embedding and we
 *    rank by cosine similarity instead.
 *
 * Either way, retrieval is deterministic and server-side: the model never picks
 * the facts, it only phrases the ones we hand it.
 */

export type KbChunk = {
  id: string;
  title: string;
  topic: string;
  confidence: string;
  source: string;
  text: string;
};

export type KbHit = KbChunk & { score: number };

const CHUNKS = (kb as { chunks: KbChunk[] }).chunks;

// --- lexical retrieval ----------------------------------------------------

const STOP = new Set([
  "the", "a", "an", "and", "or", "but", "to", "of", "in", "on", "for", "with",
  "is", "are", "was", "were", "be", "been", "do", "does", "did", "how", "what",
  "why", "when", "who", "i", "you", "my", "me", "it", "that", "this", "can",
  "should", "would", "could", "about", "at", "as", "if", "so", "we", "they",
  "have", "has", "had", "will", "am", "get", "got",
]);

function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP.has(t));
}

// Light stemming so "bills" matches "bill", "spending" matches "spend", etc.
function stem(t: string): string {
  return t
    .replace(/(ing|ed|ies|es|s)$/i, "")
    .replace(/y$/i, "i");
}

const CHUNK_TOKENS: Map<string, Map<string, number>> = new Map(
  CHUNKS.map((c) => {
    const counts = new Map<string, number>();
    const titleTokens = tokenize(c.title + " " + c.topic).map(stem);
    const bodyTokens = tokenize(c.text).map(stem);
    for (const t of titleTokens) counts.set(t, (counts.get(t) ?? 0) + 3); // title weight
    for (const t of bodyTokens) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [c.id, counts] as const;
  }),
);

export function lexicalSearch(query: string, k = 4): KbHit[] {
  const qTokens = Array.from(new Set(tokenize(query).map(stem)));
  if (qTokens.length === 0) return [];
  const scored = CHUNKS.map((c) => {
    const counts = CHUNK_TOKENS.get(c.id)!;
    let score = 0;
    for (const qt of qTokens) score += counts.get(qt) ?? 0;
    // normalize slightly by matched-term coverage so broad chunks don't dominate
    const matched = qTokens.filter((qt) => counts.has(qt)).length;
    score *= 1 + matched / qTokens.length;
    return { ...c, score };
  });
  return scored
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

// --- semantic retrieval (optional) ----------------------------------------

type EmbeddingRecord = { id: string; embedding: number[] };
let EMBEDDINGS: Map<string, number[]> | null | undefined;

function loadEmbeddings(): Map<string, number[]> | null {
  if (EMBEDDINGS !== undefined) return EMBEDDINGS;
  try {
    const p = path.join(process.cwd(), "data", "knowledge-base.embeddings.json");
    const raw = JSON.parse(fs.readFileSync(p, "utf8")) as EmbeddingRecord[];
    EMBEDDINGS = new Map(raw.map((r) => [r.id, r.embedding]));
  } catch {
    EMBEDDINGS = null; // not built yet — caller should fall back to lexical
  }
  return EMBEDDINGS;
}

export function hasEmbeddings(): boolean {
  return loadEmbeddings() !== null;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export function semanticSearch(queryEmbedding: number[], k = 4): KbHit[] {
  const emb = loadEmbeddings();
  if (!emb) return [];
  const scored = CHUNKS.map((c) => {
    const v = emb.get(c.id);
    const score = v ? cosine(queryEmbedding, v) : 0;
    return { ...c, score };
  });
  return scored
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

export function allChunks(): KbChunk[] {
  return CHUNKS;
}
