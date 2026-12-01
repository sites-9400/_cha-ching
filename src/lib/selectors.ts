import { addMonths } from "./format";
import { cutoffForDueDay } from "./allocate";
import type { Debt, EventItem, Expense, Income, MonthLine, TemplateLine } from "./types";

export interface CutoffSummary {
  income: number;
  planned: number;
  ticked: number;
  surplus: number;
}

/** A cutoff's money. An income flagged `toSavings` counts as income AND as
 *  planned — it arrives but is already spoken for, so surplus is unchanged;
 *  once received it also counts as ticked, so the progress bar can complete. */
export function cutoffSummary(
  lines: MonthLine[],
  incomes: Income[],
  cutoff: 1 | 2,
  received?: Record<string, boolean>,
): CutoffSummary {
  const inCut = <T extends { cutoff: 1 | 2 }>(xs: T[]): T[] => xs.filter((x) => x.cutoff === cutoff);
  const cutIncomes = inCut(incomes);
  const income = cutIncomes.reduce((s, i) => s + i.amount, 0);
  const swept = cutIncomes.filter((i) => i.toSavings);
  const sweptTotal = swept.reduce((s, i) => s + i.amount, 0);
  const sweptReceived = swept
    .filter((i) => received?.[i.id] === true)
    .reduce((s, i) => s + i.amount, 0);
  const cutLines = inCut(lines);
  const planned = cutLines.reduce((s, l) => s + l.amount, 0) + sweptTotal;
  const ticked = cutLines.filter((l) => l.status !== "").reduce((s, l) => s + l.amount, 0) + sweptReceived;
  return { income, planned, ticked, surplus: income - planned };
}

/** A started cutoff is closed when it has lines and every one is ticked. Derived, never stored. */
export function isCutoffClosed(lines: readonly MonthLine[], cutoff: 1 | 2): boolean {
  const cut = lines.filter((l) => l.cutoff === cutoff);
  return cut.length > 0 && cut.every((l) => l.status !== "");
}

/** The cutoff to focus on open: the one `day` falls in (13–24 → 1, else 2),
 *  falling back to the other if the current one is closed; null when both
 *  are closed. Pure. */
export function focusCutoff(lines: readonly MonthLine[], day: number): 1 | 2 | null {
  const current = cutoffForDueDay(day);
  if (!isCutoffClosed(lines, current)) return current;
  const other = current === 1 ? 2 : 1;
  return isCutoffClosed(lines, other) ? null : other;
}

/** Month lines that count. A skipped line was removed from this month only —
 *  it stays in Firestore so the skip can be undone, but it is hidden from the
 *  month view and from every money calculation. Pure. */
export const activeLines = <T extends { skipped?: boolean }>(lines: readonly T[]): T[] =>
  lines.filter((l) => !l.skipped);

/** Expenses logged in `monthKey` ("YYYY-MM"), newest first, with their total.
 *  The total ships alongside the list so a header can show both without
 *  re-walking the array. Pure. */
export function monthExpenses(
  expenses: readonly Expense[],
  monthKey: string,
): { items: Expense[]; total: number } {
  const items = expenses
    .filter((e) => e.date.slice(0, 7) === monthKey)
    .sort((a, b) => b.date.localeCompare(a.date));
  return { items, total: items.reduce((s, e) => s + e.amount, 0) };
}

/** Sum of this month's Quick Add expenses drawn from envelope line `lineId`. */
export function envelopeSpent(
  expenses: readonly { amount: number; date: string; envelopeLineId?: string }[],
  monthKey: string,
  lineId: string,
): number {
  return expenses
    .filter((e) => e.envelopeLineId === lineId && e.date.slice(0, 7) === monthKey)
    .reduce((s, e) => s + e.amount, 0);
}

type ExpenseLike = {
  amount: number; date: string; envelopeLineId?: string; fundedBySavings?: boolean; budgetGroup?: string;
  paidWithDebtId?: string; recordOnly?: boolean;
};

/** Envelope lines per budget group ("" ≡ ungrouped, excluded). Pure. */
function envelopeGroups(lines: readonly MonthLine[]): Map<string, MonthLine[]> {
  const m = new Map<string, MonthLine[]>();
  for (const l of lines) {
    if (!l.isEnvelope || !l.budgetGroup) continue;
    const g = m.get(l.budgetGroup);
    if (g) g.push(l); else m.set(l.budgetGroup, [l]);
  }
  return m;
}

/** This month's spending against a budget group: expenses tagged to the group
 *  PLUS expenses tagged to any of its member lines (legacy per-line tags). Pure. */
export function groupSpent(
  expenses: readonly ExpenseLike[],
  monthKey: string,
  group: string,
  lines: readonly MonthLine[],
): number {
  const memberIds = new Set(
    lines.filter((l) => l.isEnvelope && l.budgetGroup === group).map((l) => l.id),
  );
  return expenses
    .filter((e) => e.date.slice(0, 7) === monthKey
      && (e.budgetGroup === group || (!!e.envelopeLineId && memberIds.has(e.envelopeLineId))))
    .reduce((s, e) => s + e.amount, 0);
}

/**
 * Unplanned spending charged to `cutoff`:
 *  - envelope-less expenses, attributed by the date's day (13–24 → 1, else 2),
 *    rolled to the other cutoff when the attributed one is closed, and to
 *    nowhere (tracking-only) when both are closed;
 *  - each ungrouped envelope line's overspend excess (spent − amount, min 0)
 *    in its own cutoff;
 *  - each budget group's overspend excess (spent − combined amount, min 0),
 *    charged once to the group's latest cutoff.
 * Expenses whose envelopeLineId/budgetGroup no longer matches anything count
 * as envelope-less. Savings-funded and card-paid expenses never touch cutoff cash.
 */
export function unplannedForCutoff(
  expenses: readonly ExpenseLike[],
  monthKey: string,
  cutoff: 1 | 2,
  lines: readonly MonthLine[],
): number {
  const closed = { 1: isCutoffClosed(lines, 1), 2: isCutoffClosed(lines, 2) };
  const lineById = new Map(lines.map((l) => [l.id, l]));
  const groups = envelopeGroups(lines);
  const attribute = (day: number): 1 | 2 | null => {
    const first = cutoffForDueDay(day);
    if (!closed[first]) return first;
    const other = first === 1 ? 2 : 1;
    return closed[other] ? null : other;
  };

  let total = 0;
  for (const e of expenses) {
    if (e.date.slice(0, 7) !== monthKey) continue;
    if (e.recordOnly) continue; // history only (receipt-email log) — never touches cutoff cash
    if (e.fundedBySavings) continue; // paid from savings — never touches cutoff cash
    if (e.paidWithDebtId) continue; // charged to a card — debt grew instead; cash leaves when the bill is paid
    if (e.budgetGroup && groups.has(e.budgetGroup)) continue; // drawn from a group pool
    const envLine = e.envelopeLineId ? lineById.get(e.envelopeLineId) : undefined;
    if (envLine?.isEnvelope) continue; // drawn from the envelope, counted below as excess only
    if (attribute(Number(e.date.slice(8, 10))) === cutoff) total += e.amount;
  }
  // A budget only exists once its line is ticked (the money is on hand):
  // unticked lines contribute nothing to the available pool yet.
  for (const l of lines) {
    if (!l.isEnvelope || l.budgetGroup || l.cutoff !== cutoff) continue;
    const funded = l.status !== "" ? l.amount : 0;
    total += Math.max(0, envelopeSpent(expenses, monthKey, l.id) - funded);
  }
  for (const [name, members] of groups) {
    const latest = Math.max(...members.map((l) => l.cutoff)) as 1 | 2;
    if (latest !== cutoff) continue;
    const funded = members.filter((l) => l.status !== "").reduce((s, l) => s + l.amount, 0);
    total += Math.max(0, groupSpent(expenses, monthKey, name, lines) - funded);
  }
  return total;
}

export interface DebtTotals {
  total: number;
  blitz: number; // interest-bearing (non-BNPL) debt only
}

/** Installment progress (e.g. 1 of 12 paid) from the balance left; null when the plan has no schedule. */
export function installmentProgress(d: Debt): { paid: number; total: number } | null {
  if (!d.installments || !d.amortization || d.amortization <= 0) return null;
  const left = Math.min(d.installments, Math.max(0, Math.round(d.currentBalance / d.amortization)));
  return { paid: d.installments - left, total: d.installments };
}

export interface MyCardDebt {
  mine: number;         // cards + installments, my share only
  cards: number;        // revolving cards (non-BNPL), minus what others owe on them
  installments: number; // installment plans, excl. the land loan, the laptop and friends' Bruno share
  friendsBruno: number;
  othersOwe: number;    // othersOwe summed over active debts
  laptop: number;
  land: number;
}

/** "My card debt" for the Debts header: card + installment balances that are mine.
 *  Leaves out the land loan (not a card), Ezekiel's laptop, the friends' 5/6 of the
 *  Bruno tickets and whatever othersOwe says other people owe on a card. */
export function myCardDebt(
  debts: Debt[],
  ids: { bruno: string; brunoMyShare: number; laptop: string; land: string },
): MyCardDebt {
  const active = debts.filter((d) => d.active);
  const bal = (id: string) => active.find((d) => d.id === id)?.currentBalance ?? 0;
  const othersOwe = active.reduce((s, d) => s + (d.othersOwe ?? 0), 0);
  const friendsBruno = bal(ids.bruno) * (1 - ids.brunoMyShare);
  const laptop = bal(ids.laptop);
  const land = bal(ids.land);
  const cards = active.filter((d) => !d.isBNPL).reduce((s, d) => s + d.currentBalance - (d.othersOwe ?? 0), 0);
  const installments = active
    .filter((d) => d.isBNPL && d.id !== ids.laptop && d.id !== ids.land)
    .reduce((s, d) => s + d.currentBalance - (d.othersOwe ?? 0), 0) - friendsBruno;
  return { mine: cards + installments, cards, installments, friendsBruno, othersOwe, laptop, land };
}

export function debtTotals(debts: Debt[]): DebtTotals {
  const active = debts.filter((d) => d.active);
  const total = active.reduce((s, d) => s + d.currentBalance, 0);
  const blitz = active.filter((d) => !d.isBNPL).reduce((s, d) => s + d.currentBalance, 0);
  return { total, blitz };
}

/** Naive projection: blitz debt / monthly paydown, ceilinged, from given month. */
export function projectDebtFreeMonth(
  debts: Debt[],
  monthlyPaydown: number,
  fromMonth: string,
): string {
  const { blitz } = debtTotals(debts);
  if (blitz <= 0 || monthlyPaydown <= 0) return fromMonth;
  return addMonths(fromMonth, Math.ceil(blitz / monthlyPaydown) - 1);
}

/** Rollover: template copy (status blank) + this month's events as one-off lines (per event's cutoff, default 2). */
export function generateMonthLines(
  template: TemplateLine[],
  events: EventItem[],
  monthKey: string,
): MonthLine[] {
  const base: MonthLine[] = template.map((t) => ({ ...t, status: "", oneOff: false }));
  const oneOffs: MonthLine[] = events
    .filter((e) => e.month === monthKey)
    .map((e, i) => ({
      id: `event-${e.id}`,
      name: e.name,
      amount: e.amount,
      channel: e.channel ?? "CASH",
      cutoff: e.cutoff ?? 2,
      order: 1000 + i,
      status: "",
      oneOff: true,
      ...(e.debtId ? { debtId: e.debtId } : {}),
      ...(e.debtSplits?.length ? { debtSplits: e.debtSplits } : {}),
    }));
  return [...base, ...oneOffs];
}
