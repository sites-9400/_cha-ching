import type { Debt, Expense, StatementCharge } from "./types";

const MATCH_PESO = 1;
const MATCH_DAYS = 3;

const dayNum = (iso: string): number => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;

/** Statement lines as calendar entries (Eve 2026-11-23: card charges from statements, like
 *  Grab via MariBank, must show on the spending calendar). Display-only and record-only:
 *  never written, never in money math. Credits/refunds (amount <= 0) are left out, and a
 *  line that matches an expense already shown (within PHP 1 and 3 days, one-to-one) is
 *  skipped so nothing appears twice. */
export function statementSpend(
  charges: readonly StatementCharge[],
  expenses: readonly Pick<Expense, "amount" | "date">[],
  debts: readonly Pick<Debt, "id" | "channel">[],
): Expense[] {
  const channelOf = new Map(debts.map((d) => [d.id, d.channel]));
  const used = new Set<number>();
  const out: Expense[] = [];
  for (const c of [...charges].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!(c.amount > 0) || !c.date) continue;
    const cd = dayNum(c.date);
    const hit = expenses.findIndex((e, i) =>
      !used.has(i) && Math.abs(e.amount - c.amount) <= MATCH_PESO && Math.abs(dayNum(e.date) - cd) <= MATCH_DAYS);
    if (hit >= 0) { used.add(hit); continue; }
    out.push({
      id: `sc-${c.id}`,
      amount: c.amount,
      category: c.category || "Card charge",
      channel: channelOf.get(c.debtId) ?? "OTHER",
      note: c.note.replace(/\s*\(Credit Card Transaction\)\s*/i, " ").trim(),
      date: `${c.date}T12:00:00`,
      recordOnly: true,
      fromStatement: true,
    } as Expense);
  }
  return out;
}
