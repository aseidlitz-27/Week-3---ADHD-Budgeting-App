import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Personal-finance retrieval for the Closed-RAG coach.
 *
 * Reads ONLY the signed-in user's own rows — the database's owner-only Row Level
 * Security guarantees the query can never return anyone else's data. Every figure
 * the coach reports about the user's money is computed here, in code, from real
 * records — the model is never asked to know or calculate them.
 */

type Num = number | string | null;
const n = (v: Num): number => (v == null ? 0 : Number(v)) || 0;

function daysAgoISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}
const todayISO = () => new Date().toISOString().slice(0, 10);

export type AccountRow = {
  name: string;
  type: string | null;
  balance: number;
  status: string | null;
};
export type BillRow = {
  name: string;
  amount: number;
  due_date: string | null;
  recurrence: string | null;
  status: string | null;
  is_subscription: boolean;
};
export type TxnRow = {
  amount: number;
  type: string;
  merchant: string | null;
  category: string;
  occurred_on: string;
};
export type CategoryTotal = { category: string; total: number };

export type FinanceSnapshot = {
  hasData: boolean;
  asOf: string;
  totalBalance: number;
  accounts: AccountRow[];
  safeToSpend: number;
  safeToSpendBuffer: number;
  upcomingUnpaidBills: BillRow[];
  upcomingUnpaidBillsTotal: number;
  subscriptions: BillRow[];
  spending30ByCategory: CategoryTotal[];
  totalSpent30: number;
  totalIncome30: number;
  incomeSources: { source: string; amount: number; recurrence: string | null }[];
  recentTransactions: TxnRow[];
  relevantTransactions: TxnRow[];
};

/** Pull the user's data and compute a grounded snapshot. */
export async function getFinanceSnapshot(
  supabase: SupabaseClient,
  question: string,
): Promise<FinanceSnapshot> {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const empty: FinanceSnapshot = {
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
  if (!user) return empty;

  // All queries are RLS-scoped to this user automatically.
  const [accountsRes, billsRes, catsRes, txnsRes, incomesRes, settingsRes] =
    await Promise.all([
      supabase.from("accounts").select("name,type,current_balance,connection_status"),
      supabase.from("bills").select("name,amount,due_date,recurrence,status,is_subscription"),
      supabase.from("categories").select("id,name"),
      supabase
        .from("transactions")
        .select("amount,type,merchant,category_id,occurred_on")
        .gte("occurred_on", daysAgoISO(90))
        .order("occurred_on", { ascending: false })
        .limit(600),
      supabase.from("incomes").select("source_name,amount,recurrence,next_date"),
      supabase.from("settings").select("safe_to_spend_buffer").maybeSingle(),
    ]);

  const accounts: AccountRow[] = (accountsRes.data ?? []).map((a) => ({
    name: a.name,
    type: a.type,
    balance: n(a.current_balance),
    status: a.connection_status,
  }));
  const totalBalance = accounts.reduce((s, a) => s + a.balance, 0);

  const catById = new Map<string, string>(
    (catsRes.data ?? []).map((c: { id: string; name: string }) => [c.id, c.name]),
  );

  const today = todayISO();
  const allBills: BillRow[] = (billsRes.data ?? []).map((b) => ({
    name: b.name,
    amount: n(b.amount),
    due_date: b.due_date,
    recurrence: b.recurrence,
    status: b.status,
    is_subscription: !!b.is_subscription,
  }));
  const upcomingUnpaidBills = allBills
    .filter((b) => (b.status ?? "").toLowerCase() !== "paid" && (!b.due_date || b.due_date >= today))
    .sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""));
  const upcomingUnpaidBillsTotal = upcomingUnpaidBills.reduce((s, b) => s + b.amount, 0);
  const subscriptions = allBills.filter((b) => b.is_subscription);

  const txns: TxnRow[] = (txnsRes.data ?? []).map((t) => ({
    amount: n(t.amount),
    type: t.type,
    merchant: t.merchant,
    category: (t.category_id && catById.get(t.category_id)) || "Uncategorized",
    occurred_on: t.occurred_on,
  }));

  const cutoff30 = daysAgoISO(30);
  const txns30 = txns.filter((t) => t.occurred_on >= cutoff30);
  const spendMap = new Map<string, number>();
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
  const spending30ByCategory: CategoryTotal[] = Array.from(spendMap.entries())
    .map(([category, total]) => ({ category, total }))
    .sort((a, b) => b.total - a.total);

  const buffer = n(settingsRes.data?.safe_to_spend_buffer);
  const safeToSpend = totalBalance - upcomingUnpaidBillsTotal - buffer;

  const incomeSources = (incomesRes.data ?? []).map(
    (i: { source_name: string; amount: Num; recurrence: string | null }) => ({
      source: i.source_name,
      amount: n(i.amount),
      recurrence: i.recurrence,
    }),
  );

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

/** Surface transactions that match words in the question (merchant or category). */
function selectRelevantTransactions(txns: TxnRow[], question: string): TxnRow[] {
  const q = question.toLowerCase();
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
