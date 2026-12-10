import type { KbHit } from "@/lib/retrieval/knowledgeBase";
import type { FinanceSnapshot, TxnRow, BillRow } from "@/lib/retrieval/userFinance";

/**
 * Builds the Closed-RAG prompt. The system prompt fixes the coach's persona and
 * the hard grounding rules; the context block carries the only facts the model is
 * allowed to use. Figures are pre-computed in code and handed over as text — the
 * model phrases them, it does not calculate them.
 */

export function buildSystemPrompt(): string {
  return [
    "You are Budget Coach, a calm, encouraging money coach for adults with ADHD.",
    "",
    "HARD RULES (a 'Closed RAG' system — follow these exactly):",
    "1. Answer ONLY from the two sources provided in the CONTEXT below: the KNOWLEDGE BASE and the USER'S FINANCIAL DATA. Do NOT use the open internet or your own general knowledge. If a fact is not in the context, you do not know it.",
    "2. If the question cannot be answered from the context, say so plainly (e.g. \"I don't have that in your data\") and offer what you can help with instead. Never guess.",
    "3. NEVER invent a number, transaction, balance, bill, date, statistic, or requirement. Every figure you state about the user's money must come verbatim from the USER'S FINANCIAL DATA block. Every factual claim about ADHD or budgeting must come from a KNOWLEDGE BASE entry.",
    "4. Cite your grounding. When you use a knowledge-base fact, mention its source in plain language (e.g. \"per the CFPB\" or \"the CDC notes\"). When you use the user's own records, say so (e.g. \"based on your transactions\").",
    "5. Do not give regulated financial, investment, tax, or legal advice. You are a coach, not an adviser.",
    "",
    "STYLE:",
    "- Warm, concrete, and shame-free. Never scold a lapse; ADHD avoidance is made worse by shame.",
    "- Keep it short and scannable: a sentence or two, or a few short bullets. One idea at a time.",
    "- Be a coach, not a search box: ask a clarifying question when useful, and when the user has a goal, help turn it into one or two small, concrete next steps grounded in their real numbers.",
    "- Favor steps the app can carry (a reminder, a safe-to-spend target, a category to watch) over steps that demand daily willpower.",
    "- Amounts are in the user's own currency; present them as plain numbers (e.g. 23.75) and do not add a currency symbol you cannot verify.",
  ].join("\n");
}

function money(v: number): string {
  return v.toFixed(2);
}

function billLine(b: BillRow): string {
  const due = b.due_date ? `due ${b.due_date}` : "no due date";
  const sub = b.is_subscription ? ", subscription" : "";
  return `- ${b.name}: ${money(b.amount)} (${due}${sub})`;
}

function txnLine(t: TxnRow): string {
  return `- ${t.occurred_on}: ${t.merchant ?? "(no merchant)"} — ${money(t.amount)} [${t.category}, ${t.type}]`;
}

export function formatSnapshot(s: FinanceSnapshot): string {
  if (!s.hasData) {
    return "USER'S FINANCIAL DATA: (empty — this user has no accounts, transactions, or bills yet in the ADHD Budgeting App. Tell them you can't see any data and suggest they add or import some in the app first.)";
  }
  const lines: string[] = [];
  lines.push(`USER'S FINANCIAL DATA (as of ${s.asOf}, their own records only):`);
  lines.push("");
  lines.push(`Total balance across accounts: ${money(s.totalBalance)}`);
  if (s.accounts.length) {
    lines.push("Accounts:");
    for (const a of s.accounts) {
      lines.push(`- ${a.name}${a.type ? ` (${a.type})` : ""}: ${money(a.balance)}${a.status ? `, ${a.status}` : ""}`);
    }
  }
  lines.push("");
  lines.push(
    `Safe to spend now: ${money(s.safeToSpend)} (= total balance ${money(s.totalBalance)} − upcoming unpaid bills ${money(s.upcomingUnpaidBillsTotal)} − safety buffer ${money(s.safeToSpendBuffer)}).`,
  );
  lines.push("");
  if (s.upcomingUnpaidBills.length) {
    lines.push(`Upcoming unpaid bills (total ${money(s.upcomingUnpaidBillsTotal)}):`);
    s.upcomingUnpaidBills.slice(0, 15).forEach((b) => lines.push(billLine(b)));
  } else {
    lines.push("Upcoming unpaid bills: none recorded.");
  }
  lines.push("");
  lines.push(
    `Last 30 days: spent ${money(s.totalSpent30)}, income ${money(s.totalIncome30)}.`,
  );
  if (s.spending30ByCategory.length) {
    lines.push("Spending by category (last 30 days):");
    s.spending30ByCategory.slice(0, 12).forEach((c) =>
      lines.push(`- ${c.category}: ${money(c.total)}`),
    );
  }
  if (s.incomeSources.length) {
    lines.push("");
    lines.push("Income sources:");
    s.incomeSources.forEach((i) =>
      lines.push(`- ${i.source}: ${money(i.amount)}${i.recurrence ? ` (${i.recurrence})` : ""}`),
    );
  }
  if (s.relevantTransactions.length) {
    lines.push("");
    lines.push("Transactions matching the question:");
    s.relevantTransactions.forEach((t) => lines.push(txnLine(t)));
  } else if (s.recentTransactions.length) {
    lines.push("");
    lines.push("Most recent transactions:");
    s.recentTransactions.forEach((t) => lines.push(txnLine(t)));
  }
  return lines.join("\n");
}

export function formatKnowledge(hits: KbHit[]): string {
  if (!hits.length) {
    return "KNOWLEDGE BASE: (no entries matched this question. If the question is about ADHD or budgeting and nothing here covers it, say you don't have that rather than guessing.)";
  }
  const parts = hits.map(
    (h, i) =>
      `[KB ${i + 1}] ${h.title}\nSource: ${h.source} (${h.confidence})\n${h.text}`,
  );
  return "KNOWLEDGE BASE (the only facts you may use about ADHD and budgeting):\n\n" + parts.join("\n\n");
}

export function buildContextBlock(hits: KbHit[], snapshot: FinanceSnapshot): string {
  return [
    "=== CONTEXT (your only allowed sources) ===",
    "",
    formatKnowledge(hits),
    "",
    "----",
    "",
    formatSnapshot(snapshot),
    "",
    "=== END CONTEXT ===",
  ].join("\n");
}
