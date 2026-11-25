import { useEffect, useState } from "react";
import { monthLabel } from "../lib/clock";
import { peso } from "../lib/format";
import { cutoffSummary, focusCutoff, isCutoffClosed } from "../lib/selectors";
import { paymentsForLine } from "../lib/debtSplits";
import { cycleMinimums } from "../lib/cycles";
import { LINE_SORTS, parseLineSortKey, parsePaidFirst, type LineSortKey } from "../lib/lineSort";
import { useCollection } from "../hooks/useCollection";
import { useCollectionGroup } from "../hooks/useCollectionGroup";
import { useDoc } from "../hooks/useDoc";
import { useSwipe } from "../hooks/useSwipe";
import { debtsCol, eventsCol, expensesCol, monthDoc, templateLines } from "../lib/paths";
import { deleteMonthLine, deleteTemplateLine, restartMonth, skipLineForMonth, syncMonthFromTemplate, toggleLinePaid } from "../lib/repo";
import { showToast } from "../lib/toast";
import type { Debt, DebtCycle, EventItem, Expense, MonthLine, TemplateLine } from "../lib/types";
import { useMonth } from "./MonthProvider";
import HeaderBand from "./HeaderBand";
import CutoffSection from "./CutoffSection";
import WhereItGoes from "./WhereItGoes";
import { ChevronLeft, ChevronRight, NAV_BTN } from "./HeaderBand";
import type { PaymentRec } from "./DebtPlan";
import DueSoonStrip from "./DueSoonStrip";
import AddOneOff from "./AddOneOff";
import EditLineDialog from "./EditLineDialog";
import ConfirmDialog from "./ConfirmDialog";

export default function ThisMonth() {
  const { viewedKey, currentKey, mode, editable, lines, skippedLines, incomes, ready, goPrev, goNext, start } = useMonth();
  // Swipe left = next month, right = previous month (phone).
  const swipe = useSwipe(goNext, goPrev);
  const debts = useCollection<Debt>(debtsCol());
  const payments = useCollectionGroup<PaymentRec>("payments");
  const cycles = useCollectionGroup<DebtCycle>("cycles");
  // Net = what's still owed on each entered statement minimum; gross = the full
  // minimum (start-of-cutoff view for SendPlan's "full" mode).
  const cycleMins = cycleMinimums(debts, cycles, payments, new Date());
  const cycleMinsGross = cycleMinimums(debts, cycles, [], new Date());
  const expenses = useCollection<Expense>(expensesCol());
  const meta = useDoc<{ receivedIncomes?: Record<string, boolean> }>(monthDoc(viewedKey));
  const received = meta?.receivedIncomes ?? {};
  // For projected months the plan is forward-simulated from these globals:
  const template = useCollection<TemplateLine>(templateLines());
  const events = useCollection<EventItem>(eventsCol());
  const [adding, setAdding] = useState(false);
  const [editingLine, setEditingLine] = useState<MonthLine | null>(null);
  const [lineSort, setLineSortState] = useState<LineSortKey>(() => parseLineSortKey(localStorage.getItem("month-line-sort")));
  const setLineSort = (k: LineSortKey) => {
    setLineSortState(k);
    localStorage.setItem("month-line-sort", k);
  };
  // "Paid first" is a toggle that combines with any sort (Eve 2026-11-26).
  const [paidFirst, setPaidFirstState] = useState<boolean>(() =>
    parsePaidFirst(localStorage.getItem("month-line-paid-first"), localStorage.getItem("month-line-sort")));
  const togglePaidFirst = () => {
    const next = !paidFirst;
    setPaidFirstState(next);
    localStorage.setItem("month-line-paid-first", next ? "1" : "0");
  };
  const [confirmLine, setConfirmLine] = useState<MonthLine | null>(null);
  const [busyIncome, setBusyIncome] = useState<string | null>(null);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [scope, setScope] = useState<1 | 2 | "month" | null>(null);
  // Closed cutoffs start collapsed so the open cutoff sits on top. Initialized
  // on load / month change only — ticking a cutoff closed mid-session must not
  // snap it shut. null = not yet initialized (render falls back to live state).
  const [collapsed, setCollapsed] = useState<Record<1 | 2, boolean> | null>(null);
  useEffect(() => {
    // While a month's data is still loading, drop the snapshot so the render falls
    // back to live closed-state — otherwise the previous month's snapshot (e.g. a
    // closed August cutoff 1) leaks onto the new month before its lines arrive.
    if (!ready) { setCollapsed(null); return; }
    // Only a fully-ticked (closed) cutoff starts collapsed; the open one stays expanded,
    // regardless of today's date. (Date-based auto-collapse hid cutoff 1 on days outside 13–24.)
    // `ready` gates on the viewed month's own data (useCollection now clears on path
    // change), so `lines` here belongs to viewedKey.
    setCollapsed({ 1: isCutoffClosed(lines, 1), 2: isCutoffClosed(lines, 2) });
    // Re-init on month change only — `lines` deliberately not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, viewedKey]);
  const toggleCutoff = (c: 1 | 2) => setCollapsed((prev) => {
    const base = prev ?? { 1: isCutoffClosed(lines, 1), 2: isCutoffClosed(lines, 2) };
    return { ...base, [c]: !base[c] };
  });

  const projected = mode === "projected";

  const modeLabel = mode === "past" ? "history" : projected ? "projected" : "started early";
  const navLeft = (
    <button
      onClick={goPrev}
      aria-label="Previous month"
      className={NAV_BTN}
    ><ChevronLeft /></button>
  );
  const navRight = (
    <button
      onClick={goNext}
      aria-label="Next month"
      className={NAV_BTN}
    ><ChevronRight /></button>
  );

  if (!ready) {
    return (
      <main className="p-4 pt-[calc(env(safe-area-inset-top)+1rem)]">
        <div className="flex items-center justify-center gap-2 mb-4">
          {navLeft}
          <h1 className="font-display font-semibold text-[18px] leading-6 min-w-[9rem] text-center text-ink">{monthLabel(viewedKey)}</h1>
          {navRight}
        </div>
        <div className="p-6 text-center text-ink-2">Setting up {monthLabel(viewedKey)}…</div>
      </main>
    );
  }

  const focus = focusCutoff(lines, new Date().getDate()) ?? 2;
  const totalSurplus = cutoffSummary(lines, incomes, 1, received).surplus + cutoffSummary(lines, incomes, 2, received).surplus;
  const shown = scope ?? focus;
  const s1 = cutoffSummary(lines, incomes, 1, received), s2 = cutoffSummary(lines, incomes, 2, received);
  const shownSummary = shown === "month"
    ? { planned: s1.planned + s2.planned, income: s1.income + s2.income, surplus: s1.surplus + s2.surplus }
    : shown === 1 ? s1 : s2;

  return (
    <>
      <HeaderBand
        title="Total surplus"
        value={peso(totalSurplus)}
        label={`${monthLabel(viewedKey)}${mode !== "current" ? ` · ${modeLabel}` : ""}`}
        left={navLeft}
        right={navRight}
      />
      <main className="p-4 min-h-[70vh]" style={{ touchAction: "pan-y" }} {...swipe}>

      {mode === "current" && <DueSoonStrip />}

      {projected && (
        <div className="mb-4 rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
          Projected from your template + this month's events. Nothing here is saved.
          <button onClick={start} className="flex items-center min-h-11 mt-1 font-semibold text-ink">Start {monthLabel(viewedKey)} →</button>
        </div>
      )}

      <section aria-label="Month tools">
      {editable && (
        <div className="mb-3">
          <div className="flex gap-3 text-[14px] flex-wrap">
            <button onClick={() => setAdding(true)} className="inline-flex items-center min-h-11 px-2 -mx-2 font-semibold text-ink">+ Add one-off</button>
            {mode === "current" && (
              <button onClick={() => void syncMonthFromTemplate(viewedKey)} className="inline-flex items-center min-h-11 px-2 -mx-2 font-medium text-ink-2">Sync from template</button>
            )}
            <button onClick={() => setConfirmRestart(true)} className="inline-flex items-center min-h-11 px-2 -mx-2 font-semibold text-[15px] text-marker-red-text">Restart month</button>
          </div>
          <p className="text-[12px] leading-4 text-ink-2 mt-1">Tip: long-press a line to rename or change its amount for this month.</p>
        </div>
      )}

      <div className="flex items-center gap-1.5 mb-3 min-w-0">
        <span className="text-[12px] text-ink-2 shrink-0">Sort</span>
        <button
          data-no-swipe
          onClick={togglePaidFirst}
          aria-pressed={paidFirst}
          className={`shrink-0 whitespace-nowrap px-3 min-h-11 inline-flex items-center rounded-full border-[1.5px] border-ink text-xs font-semibold ${paidFirst ? "bg-ink text-manila" : "text-ink"}`}
        >{paidFirst ? "✓ Paid first" : "Paid first"}</button>
        <div data-no-swipe className="flex min-w-0 max-w-full overflow-x-auto rounded-full bg-stone-100 p-0.5 text-xs font-semibold [scrollbar-width:none]">
          {LINE_SORTS.map((s) => (
            <button
              key={s.key}
              onClick={() => setLineSort(s.key)}
              className={`shrink-0 whitespace-nowrap px-3 min-h-11 inline-flex items-center rounded-full ${lineSort === s.key ? "bg-ink text-manila" : "text-ink-2"}`}
            >{s.label}</button>
          ))}
        </div>
      </div>
      </section>

      {([1, 2] as const).map((cutoff) => (
        <CutoffSection
          key={cutoff}
          cutoff={cutoff}
          lines={lines}
          skippedLines={skippedLines}
          incomes={incomes}
          expenses={expenses}
          debts={debts}
          payments={payments}
          cycleMins={cycleMins}
          cycleMinsGross={cycleMinsGross}
          received={received}
          viewedKey={viewedKey}
          currentKey={currentKey}
          mode={mode}
          editable={editable}
          projected={projected}
          template={template}
          events={events}
          lineSort={lineSort}
          paidFirst={paidFirst}
          collapsed={collapsed}
          toggleCutoff={toggleCutoff}
          busyIncome={busyIncome}
          setBusyIncome={setBusyIncome}
          setEditingLine={setEditingLine}
        />
      ))}

      <WhereItGoes
        lines={lines}
        cutoff={shown}
        title={shown === "month" ? "Going out, whole month" : "Going out, " + (shown === 1 ? "1st" : "2nd") + " cutoff"}
        total={shownSummary.planned}
        income={shownSummary.income}
        left={shownSummary.surplus}
        onScope={setScope}
      />


      {adding && <AddOneOff monthKey={viewedKey} lines={lines} onClose={() => setAdding(false)} />}
      {editingLine && (
        <EditLineDialog
          monthKey={viewedKey}
          line={editingLine}
          onClose={() => setEditingLine(null)}
          onRemove={editable && !isCutoffClosed(lines, editingLine.cutoff)
            ? (editingLine.oneOff
                ? () => void deleteMonthLine(viewedKey, editingLine.id)
                : () => setConfirmLine(editingLine))
            : undefined}
        />
      )}
      {confirmLine && (
        <ConfirmDialog
          title={`Remove ${confirmLine.name}?`}
          message="Skip it for this month only, or delete it from your recurring template so it stops appearing in future months too."
          confirmLabel="Just this month"
          secondaryLabel="Remove from template too"
          onConfirm={async () => {
            await skipLineForMonth(viewedKey, confirmLine);
            setConfirmLine(null);
          }}
          onSecondary={async () => {
            // Reverse a logged debt payment before the line disappears, so the
            // debt's balance and its payment history stay consistent.
            if (confirmLine.status !== "" && paymentsForLine(confirmLine).length > 0) {
              await toggleLinePaid(viewedKey, confirmLine);
            }
            await deleteTemplateLine(confirmLine.id);
            // Delete the month line directly: template sync leaves `overridden`
            // lines alone, so an inline-edited line would otherwise survive.
            await deleteMonthLine(viewedKey, confirmLine.id);
            await syncMonthFromTemplate(viewedKey);
            setConfirmLine(null);
          }}
          onCancel={() => setConfirmLine(null)}
        />
      )}
      {confirmRestart && (
        <ConfirmDialog
          title={`Restart ${monthLabel(viewedKey)}?`}
          message="Lines are regenerated fresh from your template: ticks, inline edits, skips, and one-offs are cleared, and the debt payments and savings moves made by ticking are rolled back. Logged expenses are kept. A backup is saved first (Settings → Backups)."
          confirmLabel="Restart"
          onConfirm={async () => {
            try {
              await restartMonth(viewedKey);
            } catch (err) {
              console.error(err);
              showToast("Restart failed. Nothing was changed");
            }
            setConfirmRestart(false);
          }}
          onCancel={() => setConfirmRestart(false)}
        />
      )}
      </main>
    </>
  );
}
