#!/usr/bin/env node
/**
 * ADHD Budget Coach — internal MCP server (Week 8 stretch goal).
 *
 * Exposes the signed-in user's OWN budget data as Model Context Protocol tools,
 * so an MCP host (e.g. Claude Desktop) can read grounded figures the same way the
 * in-app Closed-RAG coach does. It is "internal" on purpose: it runs locally with
 * the user's own Supabase credentials and session token, so Supabase Row Level
 * Security scopes every read to that one user — there is no new public surface and
 * no service-role key.
 *
 * The finance logic here mirrors `lib/retrieval/userFinance.ts` (the app's
 * Closed-RAG retrieval). Figures are computed in code from real rows, never by a
 * model. See ADR docs/adr/0013-internal-mcp-server-stretch.md. The duplication of
 * the snapshot logic is a deliberate trade-off to keep this server a zero-build,
 * self-contained script; a future refactor could extract a shared module.
 *
 * Data access is plain Supabase REST (PostgREST) over `fetch` — no
 * `@supabase/supabase-js`, so it runs on any Node 18+ without a WebSocket shim.
 *
 * Run:  node mcp/budget-coach-mcp-server.mjs   (or: npm run mcp:serve)
 * Requires env: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_ACCESS_TOKEN
 * (see mcp/README.md). Transport: stdio.
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

// ---- env -------------------------------------------------------------------
const SUPABASE_URL = (
  process.env.SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  ""
).replace(/\/+$/, "");
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SUPABASE_ACCESS_TOKEN = process.env.SUPABASE_ACCESS_TOKEN;

function requireEnv() {
  const missing = [];
  if (!SUPABASE_URL) missing.push("SUPABASE_URL");
  if (!SUPABASE_ANON_KEY) missing.push("SUPABASE_ANON_KEY");
  if (!SUPABASE_ACCESS_TOKEN) missing.push("SUPABASE_ACCESS_TOKEN");
  if (missing.length) {
    console.error(
      `[budget-coach-mcp] Missing env: ${missing.join(", ")}. See mcp/README.md.`,
    );
    process.exit(1);
  }
}

// Headers carry the user's access token → PostgREST/RLS run as that user.
const authHeaders = () => ({
  apikey: SUPABASE_ANON_KEY,
  Authorization: `Bearer ${SUPABASE_ACCESS_TOKEN}`,
  Accept: "application/json",
});

/** Verify the token belongs to a signed-in user; null if not. */
async function getUser() {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: authHeaders() });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

/** RLS-scoped PostgREST select. `query` is a raw query string (no leading "?"). */
async function select(table, query = "") {
  const url = `${SUPABASE_URL}/rest/v1/${table}${query ? `?${query}` : ""}`;
  const res = await fetch(url, { headers: authHeaders() });
  if (!res.ok) {
    throw new Error(`REST ${table} ${res.status}: ${await res.text().catch(() => "")}`);
  }
  return res.json();
}

// ---- finance snapshot (mirrors lib/retrieval/userFinance.ts) ----------------
const n = (v) => (v == null ? 0 : Number(v)) || 0;
const daysAgoISO = (days) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
};
const todayISO = () => new Date().toISOString().slice(0, 10);

async function getFinanceSnapshot(question = "") {
  const empty = {
    hasData: false,
    asOf: todayISO(),
    totalBalance: 0,
    accounts: [],
    safeToSpend: 0,
    safeToSpendBuffer: 0,
    upcomingUnpaidBills: [],
    upcomingUnpaidBillsTotal: 0,
    subscriptions: [],
    spending30ByCategory: [],
    totalSpent30: 0,
    totalIncome30: 0,
    incomeSources: [],
    recentTransactions: [],
    relevantTransactions: [],
  };

  const user = await getUser();
  if (!user || !user.id) return empty;

  // All queries are RLS-scoped to this user automatically.
  const [accountsData, billsData, catsData, txnsData, incomesData, settingsData] =
    await Promise.all([
      select("accounts", "select=name,type,current_balance,connection_status"),
      select("bills", "select=name,amount,due_date,recurrence,status,is_subscription"),
      select("categories", "select=id,name"),
      select(
        "transactions",
        `select=amount,type,merchant,category_id,occurred_on&occurred_on=gte.${daysAgoISO(
          90,
        )}&order=occurred_on.desc&limit=600`,
      ),
      select("incomes", "select=source_name,amount,recurrence,next_date"),
      select("settings", "select=safe_to_spend_buffer&limit=1"),
    ]);

  const accounts = (accountsData ?? []).map((a) => ({
    name: a.name,
    type: a.type,
    balance: n(a.current_balance),
    status: a.connection_status,
  }));
  const totalBalance = accounts.reduce((s, a) => s + a.balance, 0);

  const catById = new Map((catsData ?? []).map((c) => [c.id, c.name]));

  const today = todayISO();
  const allBills = (billsData ?? []).map((b) => ({
    name: b.name,
    amount: n(b.amount),
    due_date: b.due_date,
    recurrence: b.recurrence,
    status: b.status,
    is_subscription: !!b.is_subscription,
  }));
  const upcomingUnpaidBills = allBills
    .filter(
      (b) => (b.status ?? "").toLowerCase() !== "paid" && (!b.due_date || b.due_date >= today),
    )
    .sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""));
  const upcomingUnpaidBillsTotal = upcomingUnpaidBills.reduce((s, b) => s + b.amount, 0);
  const subscriptions = allBills.filter((b) => b.is_subscription);

  const txns = (txnsData ?? []).map((t) => ({
    amount: n(t.amount),
    type: t.type,
    merchant: t.merchant,
    category: (t.category_id && catById.get(t.category_id)) || "Uncategorized",
    occurred_on: t.occurred_on,
  }));

  const cutoff30 = daysAgoISO(30);
  const txns30 = txns.filter((t) => t.occurred_on >= cutoff30);
  const spendMap = new Map();
  let totalSpent30 = 0;
  let totalIncome30 = 0;
  for (const t of txns30) {
    if (t.type === "income") {
      totalIncome30 += t.amount;
    } else {
      totalSpent30 += t.amount;
      spendMap.set(t.category, (spendMap.get(t.category) ?? 0) + t.amount);
    }
  }
  const spending30ByCategory = Array.from(spendMap.entries())
    .map(([category, total]) => ({ category, total }))
    .sort((a, b) => b.total - a.total);

  const buffer = n((settingsData ?? [])[0]?.safe_to_spend_buffer);
  const safeToSpend = totalBalance - upcomingUnpaidBillsTotal - buffer;

  const incomeSources = (incomesData ?? []).map((i) => ({
    source: i.source_name,
    amount: n(i.amount),
    recurrence: i.recurrence,
  }));

  const hasData =
    accounts.length > 0 || txns.length > 0 || allBills.length > 0 || incomeSources.length > 0;

  return {
    hasData,
    asOf: today,
    totalBalance,
    accounts,
    safeToSpend,
    safeToSpendBuffer: buffer,
    upcomingUnpaidBills,
    upcomingUnpaidBillsTotal,
    subscriptions,
    spending30ByCategory,
    totalSpent30,
    totalIncome30,
    incomeSources,
    recentTransactions: txns.slice(0, 12),
    relevantTransactions: selectRelevantTransactions(txns, question),
  };
}

function selectRelevantTransactions(txns, question) {
  const q = (question || "").toLowerCase();
  const terms = q
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2);
  if (terms.length === 0) return [];
  const matched = txns.filter((t) => {
    const hay = `${t.merchant ?? ""} ${t.category}`.toLowerCase();
    return terms.some((term) => hay.includes(term));
  });
  return matched.slice(0, 20);
}

// ---- MCP tool definitions ---------------------------------------------------
const TOOLS = [
  {
    name: "get_budget_summary",
    description:
      "High-level grounded snapshot of the user's finances: total balance, safe-to-spend, 30-day income and spending, and counts of accounts, upcoming bills and subscriptions. All figures computed from the user's own rows.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_safe_to_spend",
    description:
      "The user's current safe-to-spend figure and how it is derived: total balance minus upcoming unpaid bills minus the configured buffer.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_upcoming_bills",
    description:
      "The user's upcoming unpaid bills (not yet due or undated, not marked paid), sorted by due date, with the total owed.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_spending_by_category",
    description:
      "The user's spending over the last 30 days grouped by category (highest first), with the 30-day total spent.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_recent_transactions",
    description:
      "The user's recent transactions. Optionally pass `search` to return only transactions whose merchant or category matches the words in it.",
    inputSchema: {
      type: "object",
      properties: {
        search: {
          type: "string",
          description: "Optional keywords to filter by merchant/category.",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          description: "Max transactions to return (default 12).",
        },
      },
      additionalProperties: false,
    },
  },
];

function toText(obj) {
  return { content: [{ type: "text", text: JSON.stringify(obj, null, 2) }] };
}

async function handleTool(name, args) {
  const search = typeof args?.search === "string" ? args.search : "";
  const snap = await getFinanceSnapshot(search);

  if (!snap.hasData) {
    return toText({
      note: "No financial records found for this user (or the access token is not for a signed-in user).",
      asOf: snap.asOf,
    });
  }

  switch (name) {
    case "get_budget_summary":
      return toText({
        asOf: snap.asOf,
        totalBalance: snap.totalBalance,
        safeToSpend: snap.safeToSpend,
        safeToSpendBuffer: snap.safeToSpendBuffer,
        upcomingUnpaidBillsTotal: snap.upcomingUnpaidBillsTotal,
        totalIncome30: snap.totalIncome30,
        totalSpent30: snap.totalSpent30,
        accountsCount: snap.accounts.length,
        upcomingBillsCount: snap.upcomingUnpaidBills.length,
        subscriptionsCount: snap.subscriptions.length,
      });
    case "get_safe_to_spend":
      return toText({
        asOf: snap.asOf,
        safeToSpend: snap.safeToSpend,
        formula: "totalBalance - upcomingUnpaidBillsTotal - safeToSpendBuffer",
        totalBalance: snap.totalBalance,
        upcomingUnpaidBillsTotal: snap.upcomingUnpaidBillsTotal,
        safeToSpendBuffer: snap.safeToSpendBuffer,
      });
    case "list_upcoming_bills":
      return toText({
        asOf: snap.asOf,
        upcomingUnpaidBillsTotal: snap.upcomingUnpaidBillsTotal,
        bills: snap.upcomingUnpaidBills,
      });
    case "get_spending_by_category":
      return toText({
        asOf: snap.asOf,
        totalSpent30: snap.totalSpent30,
        byCategory: snap.spending30ByCategory,
      });
    case "get_recent_transactions": {
      const limit = Math.min(Math.max(Number(args?.limit) || 12, 1), 50);
      const rows = search ? snap.relevantTransactions : snap.recentTransactions;
      return toText({ asOf: snap.asOf, search: search || null, transactions: rows.slice(0, limit) });
    }
    default:
      return { content: [{ type: "text", text: `Unknown tool: ${name}` }], isError: true };
  }
}

// ---- wire up the server -----------------------------------------------------
async function main() {
  requireEnv();
  const server = new Server(
    { name: "adhd-budget-coach", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    try {
      return await handleTool(req.params.name, req.params.arguments ?? {});
    } catch (err) {
      console.error("[budget-coach-mcp] tool error:", err);
      return {
        content: [{ type: "text", text: "Sorry — could not read that right now." }],
        isError: true,
      };
    }
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[budget-coach-mcp] ready on stdio");
}

main().catch((err) => {
  console.error("[budget-coach-mcp] fatal:", err);
  process.exit(1);
});
