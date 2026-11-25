import { useState } from "react";
import { useDoc } from "../hooks/useDoc";
import { metaDoc } from "../lib/paths";
import { peso } from "../lib/format";
import { allocateCutoff } from "../lib/allocate";
import { cutoffAllocation, fundingByChannel, paidByDebt } from "../lib/funding";
import type { Debt, Meta, MonthLine } from "../lib/types";
import type { PaymentRec } from "./DebtPlan";
import { useAccounts } from "./AccountsProvider";

/** "Send to accounts" — how much to fund each channel this cutoff (bills + debt payments). */
export default function SendPlan({
  freeCash, debts, payments, lines, monthKey, cutoff, cycleMins, cycleMinsGross, closed = false,
}: {
  freeCash: number; debts: Debt[]; payments: PaymentRec[]; lines: MonthLine[];
  monthKey: string; cutoff: 1 | 2;
  cycleMins?: ReadonlyMap<string, number>; cycleMinsGross?: ReadonlyMap<string, number>; closed?: boolean;
}) {
  const { label } = useAccounts();
  const meta = useDoc<Meta>(metaDoc());
  const incomeChannel = meta?.incomeChannel;
  const [mode, setMode] = useState<"remaining" | "full">("remaining");

  const paid = paidByDebt(payments, monthKey, cutoff);
  const paidTotal = [...paid.values()].reduce((s, n) => s + n, 0);
  // "remaining": the leftover free cash allocated on live balances (matches the debt
  // plan). "full": the whole cutoff's allocation on start-of-cutoff balances.
  // A closed cutoff plans nothing new — "remaining" shows no further sends;
  // "full" stays as the historical view of the whole cutoff.
  const alloc = mode === "remaining"
    ? closed
      ? { lines: [], shortfall: 0 }
      : allocateCutoff(Math.max(0, freeCash - paidTotal), debts, cutoff, cycleMins)
    : cutoffAllocation(freeCash, debts, paid, cutoff, cycleMinsGross);
  const sends = fundingByChannel(lines, alloc.lines, mode, incomeChannel);
  const grandTotal = sends.reduce((s, x) => s + x.total, 0);

  if (sends.length === 0) return null;

  return (
    <div className="mt-3 border-t border-stone-100 pt-3">
      <div className="flex items-center justify-between mb-1">
        <p className="font-display font-bold text-[16px] leading-5 text-ink">Send to accounts</p>
        <div className="flex rounded-full bg-stone-100 p-0.5 text-[11px] font-semibold">
          {(["remaining", "full"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`px-2.5 min-h-7 rounded-full ${mode === m ? "bg-ink text-manila" : "text-ink-2"}`}
            >
              {m === "remaining" ? "Left to send" : "Full"}
            </button>
          ))}
        </div>
      </div>
      <ul className="flex flex-col divide-y divide-rule">
        {sends.map((s) => (
          <li key={s.channel} className="flex items-center justify-between gap-2 py-1 min-h-7">
            <span className="text-[13px] leading-[17px] font-medium text-ink">{label(s.channel)}</span>
            <span className="w-[5.75rem] text-right font-display font-bold text-[14px] tabular-nums">{peso(s.total)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[11px] flex justify-between items-baseline text-ink-2">
        <span>{mode === "remaining" ? "Still to send" : "Cutoff total"}{incomeChannel ? ` (from ${label(incomeChannel)})` : ""}</span>
        <span className="w-[5.75rem] text-right font-display font-bold text-[14px] tabular-nums text-ink-2">{peso(grandTotal)}</span>
      </p>
    </div>
  );
}
