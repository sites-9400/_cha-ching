import { Fragment } from "react";
import { peso } from "../lib/format";
import { cutoffSummary, envelopeSpent, groupSpent, isCutoffClosed, unplannedForCutoff } from "../lib/selectors";
import { projectMonthPlan } from "../lib/project";
import { lineComparator, type LineSortKey } from "../lib/lineSort";
import { deleteMonthIncome, setIncomeReceived, unskipLine } from "../lib/repo";
import type { Debt, EventItem, Expense, Income, MonthLine, TemplateLine } from "../lib/types";
import type { MonthMode } from "./MonthProvider";
import LineRow from "./LineRow";
import DebtPlan, { type PaymentRec } from "./DebtPlan";
import SendPlan from "./SendPlan";
import { XIcon } from "./LineRow";

function ClosedPill() {
  return <span className="font-sans text-xs leading-4 font-semibold px-2 py-0.5 rounded-full border border-ink-2 text-ink-2">Closed</span>;
}

/** Due-day window each cutoff covers, per cutoffForDueDay: days 13-24 are the 1st cutoff, the rest the 2nd. */
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const cutoffRange = (c: 1 | 2, monthKey: string) => {
  const m = Number(monthKey.slice(5, 7)) - 1;
  const cur = MON[m] ?? "";
  const next = MON[(m + 1) % 12] ?? "";
  return c === 1 ? `${cur} 13 to 24` : `${cur} 25 to ${next} 12`;
};

function Chevron({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={open ? "M6 9l6 6 6-6" : "M9 6l6 6-6 6"} />
    </svg>
  );
}

/** One cutoff's income list, line rows, debt/send plans, and summary — the
 *  body of ThisMonth's per-cutoff map, extracted verbatim. */
export default function CutoffSection(
  {
    cutoff, lines, skippedLines, incomes, expenses, debts, payments, cycleMins, cycleMinsGross, received,
    viewedKey, currentKey, mode, editable, projected, template, events, lineSort, paidFirst,
    collapsed, toggleCutoff, busyIncome, setBusyIncome, setEditingLine,
  }: {
    cutoff: 1 | 2;
    lines: MonthLine[];
    skippedLines: MonthLine[];
    incomes: Income[];
    expenses: Expense[];
    debts: Debt[];
    payments: PaymentRec[];
    cycleMins?: ReadonlyMap<string, number>;
    cycleMinsGross?: ReadonlyMap<string, number>;
    received: Record<string, boolean>;
    viewedKey: string;
    currentKey: string;
    mode: MonthMode;
    editable: boolean;
    projected: boolean;
    template: TemplateLine[];
    events: EventItem[];
    lineSort: LineSortKey;
    paidFirst: boolean;
    collapsed: Record<1 | 2, boolean> | null;
    toggleCutoff: (c: 1 | 2) => void;
    busyIncome: string | null;
    setBusyIncome: (id: string | null) => void;
    setEditingLine: (l: MonthLine) => void;
  },
) {
  const s = cutoffSummary(lines, incomes, cutoff, received);
  const unplanned = editable ? unplannedForCutoff(expenses, viewedKey, cutoff, lines) : 0;
  const freeCash = Math.max(0, s.surplus - unplanned);
  const pct = s.planned > 0 ? Math.round((s.ticked / s.planned) * 100) : 0;
  const cutLines = lines.filter((l) => l.cutoff === cutoff).sort(lineComparator(lineSort, paidFirst));
  // With "Paid first" on and both groups present, label the two groups.
  const paidCount = cutLines.filter((l) => l.status !== "").length;
  const showGroupLabels = paidFirst && paidCount > 0 && paidCount < cutLines.length;
  const cutSkipped = skippedLines.filter((l) => l.cutoff === cutoff);
  const cutIncomes = incomes.filter((i) => i.cutoff === cutoff).sort((a, b) => a.day - b.day);
  const proj = projected ? projectMonthPlan(viewedKey, currentKey, debts, template, events, incomes) : null;
  const projAlloc = proj ? (cutoff === 1 ? proj.alloc.c1 : proj.alloc.c2) : null;
  const closed = isCutoffClosed(lines, cutoff);
  const isCollapsed = collapsed ? collapsed[cutoff] : closed;

  if (isCollapsed) {
    return (
      <section className="mb-6">
        <button
          onClick={() => toggleCutoff(cutoff)}
          className="w-full min-h-11 bg-manila rounded-xl border border-rule shadow-card px-4 py-3 flex items-center justify-between"
        >
          <span className="flex flex-col items-start text-left">
            <span className="font-display font-bold text-[22px] leading-7 text-ink flex items-center gap-2 whitespace-nowrap">
              {cutoff === 1 ? "1st cutoff" : "2nd cutoff"}
              {closed && <ClosedPill />}
            </span>
            <span className="font-sans text-[13px] leading-5 font-medium text-ink-2 whitespace-nowrap">{cutoffRange(cutoff, viewedKey)}</span>
          </span>
          <span className="flex items-center gap-2 text-ink-2">
            <span className="font-display font-bold text-[22px] leading-7 text-ink">{peso(s.surplus)}</span>
            <Chevron open={false} />
          </span>
        </button>
      </section>
    );
  }

  return (
    <section className="mb-6 bg-manila rounded-xl border border-rule shadow-card p-4">
      <h2 className="font-display font-bold text-[22px] leading-7 text-ink mb-2">
        <button onClick={() => toggleCutoff(cutoff)} className="flex items-center gap-2 min-h-11">
          {cutoff === 1 ? "1st cutoff" : "2nd cutoff"}
          <span className="font-sans text-[13px] leading-5 font-medium text-ink-2">· {cutoffRange(cutoff, viewedKey)}</span>
          {editable && closed && <ClosedPill />}
          <span className="text-ink-2"><Chevron open /></span>
        </button>
      </h2>
      {editable && (
        <div className="mb-3">
          <div className="h-2 rounded-full bg-rule overflow-hidden">
            <div className="h-full bg-ink" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1 text-[12px] leading-4 text-ink-2 tabular-nums">{peso(s.ticked)} of {peso(s.planned)} paid</p>
        </div>
      )}
      <ul className="divide-y divide-rule">
        {cutLines.map((l, i) => (
          <Fragment key={l.id}>
          {showGroupLabels && (i === 0 || i === paidCount) && (
            <li className="pt-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-ink-2">
              {i === 0 ? `Paid · ${paidCount}` : `Not paid · ${cutLines.length - paidCount}`}
            </li>
          )}
          <LineRow
            monthKey={viewedKey}
            line={l}
            readOnly={!editable}
            spent={l.isEnvelope
              ? l.budgetGroup
                ? groupSpent(expenses, viewedKey, l.budgetGroup, lines)
                : envelopeSpent(expenses, viewedKey, l.id)
              : undefined}
            budgetTotal={l.isEnvelope
              ? l.budgetGroup
                // Only ticked (on-hand) lines fund the pool — matches unplannedForCutoff.
                ? lines.filter((x) => x.isEnvelope && x.budgetGroup === l.budgetGroup && x.status !== "")
                    .reduce((s, x) => s + x.amount, 0)
                : (l.status !== "" ? l.amount : 0)
              : undefined}
            onEdit={editable ? () => setEditingLine(l) : undefined}
          />
          </Fragment>
        ))}
      </ul>

      {cutIncomes.length > 0 && (
        <><h3 className="mt-3 mb-0.5 font-display font-bold text-[16px] leading-5 text-ink">Came in</h3>
        <ul className="divide-y divide-rule">
          {cutIncomes.map((i) => (
            <IncomeRow
              key={i.id}
              income={i}
              viewedKey={viewedKey}
              editable={editable}
              busyIncome={busyIncome}
              setBusyIncome={setBusyIncome}
              received={received[i.id] === true}
            />
          ))}
        </ul></>
      )}

      {cutSkipped.length > 0 && (
        <ul className="mt-2 flex flex-col">
          {cutSkipped.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-2 text-[11px] leading-4 text-ink-2 min-h-7">
              <span className="truncate">{l.name} · skipped this month</span>
              {editable && (
                <button
                  onClick={() => void unskipLine(viewedKey, l.id)}
                  className="shrink-0 font-semibold text-ink inline-flex items-center min-h-7 px-2 -mx-2"
                >undo</button>
              )}
            </li>
          ))}
        </ul>
      )}

      {mode !== "past" && !projected && (
        <>
          <DebtPlan freeCash={freeCash} debts={debts} payments={payments} monthKey={viewedKey} cutoff={cutoff} unplanned={unplanned} cycleMins={cycleMins} closed={closed} />
          <SendPlan freeCash={freeCash} debts={debts} payments={payments} lines={cutLines} monthKey={viewedKey} cutoff={cutoff} cycleMins={cycleMins} cycleMinsGross={cycleMinsGross} closed={closed} />
        </>
      )}
      {projected && projAlloc && (
        <div className="mt-3 border-t border-rule pt-3">
          <p className="font-display font-bold text-[16px] leading-5 text-ink mb-2">Projected plan · free cash {peso(cutoff === 1 ? proj!.free.c1 : proj!.free.c2)}</p>
          <ul className="flex flex-col gap-1 text-sm">
            {projAlloc.lines.map((l) => (
              <li key={l.debtId} className="flex justify-between">
                <span className="text-ink-2">{l.name} <span className="text-xs text-ink-2">{l.kind}</span></span>
                <span className="font-display text-[17px] tabular-nums font-bold">{peso(l.amount)}</span>
              </li>
            ))}
            {projAlloc.lines.length === 0 && <li className="text-xs text-ink-2">No free cash this cutoff.</li>}
          </ul>
        </div>
      )}

      <p className="mt-2 pt-2 border-t border-rule flex justify-between items-baseline font-display font-bold text-[17px] leading-5">
        <span className="text-marker-blue">In {peso(s.income)}</span>
        <span className="text-ink">Surplus {peso(s.surplus)}</span>
      </p>
    </section>
  );
}

/** One income row within a cutoff: name, amount, receive toggle, delete (one-offs only). */
function IncomeRow(
  { income: i, viewedKey, editable, busyIncome, setBusyIncome, received: on }:
  { income: Income; viewedKey: string; editable: boolean; busyIncome: string | null;
    setBusyIncome: (id: string | null) => void; received: boolean },
) {
  const toggle = () => {
    if (!editable || busyIncome === i.id) return;
    setBusyIncome(i.id);
    void setIncomeReceived(viewedKey, i, !on).finally(() => setBusyIncome(null));
  };
  return (
    <li className="py-1 flex items-center gap-2">
      <button
        onClick={toggle}
        disabled={!editable}
        aria-pressed={on}
        aria-label={on ? `${i.name} received. Tap to undo` : `Mark ${i.name} received`}
        className="flex-1 flex items-center gap-2 text-left min-w-0 min-h-7"
      >
        <span aria-hidden="true" className="w-1 h-5 shrink-0" />
        <span
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 rounded-full border-2 flex items-center justify-center ${
            on ? "bg-marker-blue border-marker-blue text-manila" : "border-stone-300"
          }`}
        >
          {on && (
            <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          )}
        </span>
        <span className="flex-1 min-w-0 block truncate text-[13px] leading-[17px] font-medium text-ink">
          {i.name}
          <span className="text-[11px] font-normal text-ink-2">
            {" · "}Day {i.day}{i.toSavings && " · to savings"}{i.oneOff && " · one-off"}
          </span>
        </span>
      </button>
      {editable && i.oneOff && (
        <button
          onClick={() => void deleteMonthIncome(viewedKey, i)}
          aria-label={`Remove ${i.name}`}
          className="shrink-0 inline-flex items-center justify-center min-h-7 min-w-7 text-marker-red-text"
        ><XIcon /></button>
      )}
      <span className="w-[5.75rem] shrink-0 text-right font-display font-bold text-[14px] leading-[17px] tabular-nums text-marker-blue">{peso(i.amount)}</span>
    </li>
  );
}
