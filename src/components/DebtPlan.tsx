import { useState } from "react";
import { useAccounts } from "./AccountsProvider";
import { peso } from "../lib/format";
import { logDebtPayment } from "../lib/repo";
import { allocateCutoff } from "../lib/allocate";
import { paidByDebt } from "../lib/funding";
import { showToast } from "../lib/toast";
import type { Debt } from "../lib/types";
import ConfirmPayDialog from "./ConfirmPayDialog";
import { CheckIcon } from "./icons";

const CHIP_PLAIN = "text-[11px] leading-4 font-normal text-ink-2 whitespace-nowrap";

export interface PaymentRec {
  id: string; debtId: string; amount: number; monthKey: string; cutoff: 1 | 2; date: string;
  /** Set when the payment came from ticking a month line PAID (`toggleLinePaid`). */
  lineId?: string;
}

const KIND_LABEL: Record<string, string> = { target: "target", spill: "spill", minimum: "min" };

export default function DebtPlan({
  freeCash, debts, payments, monthKey, cutoff, unplanned = 0, readOnly = false, cycleMins, closed = false,
}: {
  freeCash: number; debts: Debt[]; payments: PaymentRec[]; monthKey: string; cutoff: 1 | 2;
  unplanned?: number; readOnly?: boolean; cycleMins?: ReadonlyMap<string, number>; closed?: boolean;
}) {
  const [payDebt, setPayDebt] = useState<Debt | null>(null);
  const { label } = useAccounts();

  // What's already been paid this cutoff is FIXED to the debt (by id) — immune to
  // reordering. Only the REMAINING free cash is allocated live for what's still to pay.
  const paid = paidByDebt(payments, monthKey, cutoff);
  const paidTotal = [...paid.values()].reduce((s, n) => s + n, 0);
  const remaining = Math.max(0, freeCash - paidTotal);
  // A closed cutoff is done allocating: its paid lines stay, but leftover free
  // cash is never re-planned (e.g. after a debt-priority change).
  const alloc = closed ? { lines: [], shortfall: 0 } : allocateCutoff(remaining, debts, cutoff, cycleMins);

  const paidLines = [...paid.entries()]
    .map(([debtId, amount]) => ({ debt: debts.find((d) => d.id === debtId), amount }))
    .filter((x): x is { debt: Debt; amount: number } => !!x.debt)
    .sort((a, b) => a.debt.payoffOrder - b.debt.payoffOrder);

  if (paidLines.length === 0 && alloc.lines.length === 0 && alloc.shortfall === 0) return null;

  return (
    <div className="mt-3 border-t border-stone-100 pt-3">
      <p className="font-display font-bold text-[16px] leading-5 text-ink mb-1">
        Debt plan · free cash {peso(freeCash)}
        {unplanned > 0 && <span className="font-normal text-ink-2"> (after {peso(unplanned)} unplanned)</span>}
        {closed
          ? <span className="font-normal text-ink-2"> · closed</span>
          : paidTotal > 0 && <span className="font-normal text-emerald-600"> · {peso(remaining)} left</span>}
      </p>
      <ul className="flex flex-col divide-y divide-rule">
        {/* Already paid this cutoff — fixed, ticked, not re-derived. */}
        {paidLines.map(({ debt, amount }) => (
          <li key={`paid-${debt.id}`} className="flex items-center justify-between gap-2 text-[13px] leading-[17px] py-1">
            <span className="flex items-center gap-2 min-w-0 min-h-7">
              <CheckIcon className="h-3.5 w-3.5 text-ok shrink-0" />
              <span className="truncate line-through text-ink-2">{debt.name}</span>
              <span className={CHIP_PLAIN}>{label(debt.channel)}</span>
              <span className="text-[11px] text-ok">paid</span>
            </span>
            <span className="w-[5.75rem] text-right font-display font-bold text-[14px] tabular-nums text-ink-2 shrink-0">{peso(amount)}</span>
          </li>
        ))}
        {/* Still to send — the remaining free cash, allocated live. */}
        {alloc.lines.map((l) => (
          <li key={l.debtId} className="flex items-center justify-between gap-2 text-[13px] leading-[17px] py-1">
            <button
              disabled={readOnly}
              onClick={readOnly ? undefined : () => setPayDebt(debts.find((d) => d.id === l.debtId) ?? null)}
              className="flex items-center gap-2 min-w-0 min-h-7 text-left"
            >
              <CheckIcon className="h-3.5 w-3.5 text-stone-300 shrink-0" />
              <span className="truncate font-medium">{l.name}</span>
              <span className={CHIP_PLAIN}>{label(l.channel)}</span>
              <span className="text-[11px] text-ink-2 whitespace-nowrap">{KIND_LABEL[l.kind]}</span>
            </button>
            <span className="w-[5.75rem] text-right shrink-0">
              <span className="font-display font-bold text-[14px] tabular-nums">{peso(l.amount)}</span>
              {l.minIncluded != null && (
                <span className="block text-[11px] leading-[13px] text-ink-2">incl. {peso(l.minIncluded)} min</span>
              )}
            </span>
          </li>
        ))}
      </ul>
      {alloc.shortfall > 0 && (
        <p className="mt-2 text-xs font-semibold text-red-600">
          Short {peso(alloc.shortfall)} for minimums this cutoff.
        </p>
      )}
      {payDebt && (
        <ConfirmPayDialog
          debtName={payDebt.name}
          currentBalance={payDebt.currentBalance}
          defaultAmount={alloc.lines.find((l) => l.debtId === payDebt.id)?.amount ?? payDebt.currentBalance}
          onConfirm={(amt) => {
            void logDebtPayment(payDebt.id, amt, monthKey, cutoff).catch((err) => {
              console.error(err);
              showToast("Payment didn't save — check connection");
            });
            setPayDebt(null);
          }}
          onCancel={() => setPayDebt(null)}
        />
      )}
    </div>
  );
}
