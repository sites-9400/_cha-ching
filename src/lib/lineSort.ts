import type { Channel, LineStatus } from "./types";

export type LineSortKey = "order" | "amount" | "channel" | "name";

interface Sortable { name: string; amount: number; channel: Channel; order: number; status: LineStatus }
type Cmp = (a: Sortable, b: Sortable) => number;

const isTicked = (l: Sortable) => l.status !== "";

/** Comparators for sorting expense lines within a cutoff. Pure. */
export const lineComparators: Record<LineSortKey, Cmp> = {
  order: (a, b) => a.order - b.order,
  amount: (a, b) => b.amount - a.amount, // biggest first
  channel: (a, b) => String(a.channel).localeCompare(String(b.channel)) || (a.order - b.order),
  name: (a, b) => a.name.localeCompare(b.name),
};

/** The comparator for a sort key, optionally with ticked (paid) lines on top.
 *  "Paid first" is a toggle that combines with any sort (Eve 2026-11-26): paid lines
 *  first, then each group ordered by the chosen sort. */
export function lineComparator(key: LineSortKey, paidFirst: boolean): Cmp {
  const base = lineComparators[key];
  if (!paidFirst) return base;
  return (a, b) => Number(isTicked(b)) - Number(isTicked(a)) || base(a, b);
}

export const LINE_SORTS: { key: LineSortKey; label: string }[] = [
  { key: "order", label: "Default" },
  { key: "amount", label: "Amount" },
  { key: "channel", label: "Channel" },
  { key: "name", label: "Name" },
];

/** Parse a persisted sort key; anything unknown (incl. the old "paid" key) falls back to "order". */
export function parseLineSortKey(raw: string | null): LineSortKey {
  return LINE_SORTS.some((s) => s.key === raw) ? (raw as LineSortKey) : "order";
}

/** Parse the persisted "Paid first" toggle. The old single-choice sort stored "paid"
 *  as the sort key; that carries over as the toggle on. */
export function parsePaidFirst(rawFlag: string | null, rawSort: string | null): boolean {
  return rawFlag === "1" || (rawFlag === null && rawSort === "paid");
}
