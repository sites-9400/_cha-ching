import { useState } from "react";
import { useCollection } from "../hooks/useCollection";
import { useCollectionGroup } from "../hooks/useCollectionGroup";
import { currentMonthKey } from "../lib/clock";
import { peso } from "../lib/format";
import { debtsCol } from "../lib/paths";
import { logDebtPayment, setDebtCycle, setDebtMinimum, undoDebtPayment, updateDebt } from "../lib/repo";
import { installmentProgress, myCardDebt } from "../lib/selectors";
import { averagePaydown } from "../lib/stats";
import { cutoffForDueDay } from "../lib/allocate";
import { currentCycleKey, cycleDates, daysUntil, paidInCycle } from "../lib/cycles";
import { showToast } from "../lib/toast";
import type { Debt, DebtCycle } from "../lib/types";
import ChannelIcon from "./ChannelIcon";
import ConfirmPayDialog from "./ConfirmPayDialog";
import DueSoonStrip from "./DueSoonStrip";
import StatementDialog from "./StatementDialog";
import type { PaymentRec } from "./DebtPlan";
import { useAccounts } from "./AccountsProvider";
import HeaderBand from "./HeaderBand";
import DebtFlow from "./DebtFlow";
import { XIcon } from "./LineRow";
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, PencilIcon } from "./icons";

const MONTHLY_PAYDOWN = 90164; // plan's free cash/month; fallback only, used when no payment history exists yet
// Bruno Mars tickets: 6 on one installment, 1 mine + 5 repaid by Jude (1) and Alysson (4).
// My share counts in Installments; the friends' share shows on its own.
const BRUNO_ID = "ew-inst-bruno-14650";
const BRUNO_MY_SHARE = 1 / 6;
// The EastWest laptop plan is Ezekiel's laptop, not mine: shown on its own too.
const LAPTOP_ID = "ew-laptop";
// The Maya personal loan paid for the land: not card debt, shown on its own.
const LAND_LOAN_ID = "maya-loan-220k";

/** Parse + validate a typed balance. Returns null for empty/NaN/negative. Rounded to 2dp. */
export function parseBalanceInput(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

/** Save an inline balance edit. Returns true when the edit should close (false on invalid input or a failed write). Changes ONLY currentBalance. */
export async function saveBalanceEdit(
  id: string,
  raw: string,
  update: (id: string, patch: Partial<Debt>) => Promise<void>,
  onError: () => void,
): Promise<boolean> {
  const value = parseBalanceInput(raw);
  if (value == null) return false;
  try {
    await update(id, { currentBalance: value });
  } catch (err) {
    console.error(err);
    onError();
    return false; // keep the editor open so the typed value isn't lost
  }
  return true;
}

export default function Debts() {
  const { chip, label } = useAccounts();
  const debts = useCollection<Debt>(debtsCol());
  const payments = useCollectionGroup<PaymentRec>("payments");
  const thisMonth = currentMonthKey();
  const cycles = useCollectionGroup<DebtCycle>("cycles");
  const [payDebt, setPayDebt] = useState<Debt | null>(null);
  const [stmtDebt, setStmtDebt] = useState<Debt | null>(null);
  const [minEditId, setMinEditId] = useState<string | null>(null);
  const [minValue, setMinValue] = useState("");
  const [balEditId, setBalEditId] = useState<string | null>(null);
  const [balValue, setBalValue] = useState("");
  const [showCleared, setShowCleared] = useState(false);
  const today = new Date();

  function saveMin(id: string) {
    const v = Number(minValue);
    if (v >= 0) {
      void setDebtMinimum(id, v).catch((err) => {
        console.error(err);
        showToast("Minimum didn't save — check connection");
      });
    }
    setMinEditId(null);
    setMinValue("");
  }

  async function saveBal(id: string) {
    const closed = await saveBalanceEdit(id, balValue, updateDebt, () =>
      showToast("Balance didn't save — check connection"),
    );
    if (closed) {
      setBalEditId(null);
      setBalValue("");
    }
  }

  const active = [...debts].filter((d) => d.active).sort((a, b) => a.payoffOrder - b.payoffOrder);
  const cleared = [...debts].filter((d) => !d.active).sort((a, b) => a.payoffOrder - b.payoffOrder);
  const my = myCardDebt(debts, { bruno: BRUNO_ID, brunoMyShare: BRUNO_MY_SHARE, laptop: LAPTOP_ID, land: LAND_LOAN_ID });
  const trackedIds = new Set(debts.filter((d) => d.active && !d.isBNPL).map((d) => d.id));
  const monthlyPaydown = averagePaydown(payments, trackedIds, thisMonth, 3, MONTHLY_PAYDOWN);

  return (
    <>
      <HeaderBand
        title="My card debt"
        value={peso(my.mine)}
        sub={monthlyPaydown > 0 ? `Paying ~${peso(Math.round(monthlyPaydown))}/mo on average (last 3 months)` : "No recent payments"}
      >
        <div className="mt-3 rounded-xl border border-ink/20 px-3 py-1.5 divide-y divide-ink/15">
          {([
            ["Cards", my.cards],
            ["Installments", my.installments],
          ] as const).map(([name, amt]) => (
            <div key={name} className="flex items-center justify-between py-1">
              <span className="text-[13px] font-medium text-ink/80">{name}</span>
              <span className="font-display text-[17px] font-bold tabular-nums text-ink">{peso(amt)}</span>
            </div>
          ))}
          <div className="pt-1.5 pb-0.5 text-[11px] font-semibold uppercase tracking-wide text-ink/60">Not counted above</div>
          {([
            ["Bruno Mars · friends", my.friendsBruno],
            ["Chinabank · Alysson + Joela", my.othersOwe],
            ["Ezekiel's laptop", my.laptop],
            ["Land loan (Maya)", my.land],
          ] as const).map(([name, amt]) => (
            <div key={name} className="flex items-center justify-between py-1">
              <span className="text-[13px] font-medium text-ink/70">{name}</span>
              <span className="font-display text-[15px] font-semibold tabular-nums text-ink/80">{peso(amt)}</span>
            </div>
          ))}
        </div>
      </HeaderBand>
      <main className="p-4">
      <DebtFlow />
      <DueSoonStrip />
      <ul className="flex flex-col gap-3">
        {active.map((d) => {
          const paid = d.startingBalance - d.currentBalance;
          const inst = installmentProgress(d);
          const pct = inst
            ? Math.round((inst.paid / inst.total) * 100)
            : d.startingBalance > 0 ? Math.round((paid / d.startingBalance) * 100) : 0;
          const cycleKey = d.statementDay ? currentCycleKey(d.statementDay, today) : null;
          const cycle = cycleKey ? cycles.find((c) => c.debtId === d.id && c.id === cycleKey) : undefined;
          const cycleDue = cycleKey && d.dueDay ? cycleDates(d.statementDay!, d.dueDay, cycleKey) : null;
          const cyclePaid = cycleKey ? paidInCycle(payments, d.id, d.statementDay!, cycleKey) : 0;
          const dueIn = cycleDue ? daysUntil(cycleDue.dueDate, today) : null;
          return (
            <li key={d.id} className="bg-manila rounded-xl border border-rule shadow-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-[20px] leading-6 text-ink flex items-center gap-2.5 min-w-0">
                  <ChannelIcon channel={String(d.channel)} initial={d.name.charAt(0).toUpperCase()} chipClass={chip(d.channel)} />
                  <span className="truncate flex items-center gap-2">
                    {d.name}
                    {inst && <span className="text-xs font-semibold text-stone-500 tabular-nums">{inst.paid}/{inst.total} paid</span>}
                  </span>
                </span>
                {balEditId === d.id ? (
                  <span className="flex items-center gap-1 shrink-0 text-sm">
                    <span className="text-ink-2">₱</span>
                    <input
                      type="number" inputMode="decimal" autoFocus
                      aria-label={`Balance for ${d.name}`}
                      value={balValue} onChange={(e) => setBalValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void saveBal(d.id);
                        else if (e.key === "Escape") { setBalEditId(null); setBalValue(""); }
                      }}
                      className="w-20 min-h-11 border border-stone-300 rounded px-1 outline-none tabular-nums"
                    />
                    <button
                      aria-label="Save balance" onClick={() => void saveBal(d.id)}
                      className="text-ink inline-flex items-center justify-center min-h-11 min-w-11"
                    ><CheckIcon /></button>
                    <button
                      aria-label="Cancel balance edit" onClick={() => { setBalEditId(null); setBalValue(""); }}
                      className="font-bold text-stone-500 inline-flex items-center justify-center min-h-11 min-w-11"
                    ><XIcon /></button>
                  </span>
                ) : (
                  <button
                    aria-label={`Edit balance for ${d.name}`}
                    onClick={() => { setBalEditId(d.id); setBalValue(String(d.currentBalance)); }}
                    className="font-display text-[17px] font-bold tabular-nums shrink-0 inline-flex items-center min-h-11 pl-2 -mr-1"
                  >
                    {peso(d.currentBalance)}
                    <PencilIcon className="ml-1.5 inline h-3.5 w-3.5 text-stone-500 align-baseline" />
                  </button>
                )}
              </div>
              <div className="h-2 rounded-full bg-rule my-2 overflow-hidden">
                <div
                  className={`h-full ${d.creditLimit != null && d.creditLimit > 0 && d.currentBalance / d.creditLimit >= 0.9 ? "bg-marker-red" : "bg-ink"}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              {d.creditLimit != null && d.creditLimit > 0 && (
                <p className="text-xs text-stone-500 mb-1">
                  <span className="font-display font-semibold text-ink tabular-nums">{peso(Math.max(0, d.creditLimit - d.currentBalance))}</span>
                  {" "}available of {peso(d.creditLimit)} limit
                </p>
              )}
              {d.statementDay != null && (
                <div className="mb-2">
                  <p className="text-xs text-stone-500">
                    stmt day {d.statementDay}{d.dueDay ? ` · due day ${d.dueDay}` : ""}
                    {dueIn != null && (
                      <span className={dueIn <= 3 ? "font-semibold text-red-600" : ""}>
                        {" "}· due {dueIn === 0 ? "today" : dueIn < 0 ? `${-dueIn}d ago` : `in ${dueIn}d`}
                      </span>
                    )}
                  </p>
                  {cycle ? (
                    <button onClick={() => setStmtDebt(d)} className="mt-1 w-full text-left min-h-11">
                      <span className="text-xs text-stone-500 tabular-nums">
                        {peso(Math.min(cyclePaid, cycle.minimumDue))} of {peso(cycle.minimumDue)} min paid · stmt {peso(cycle.statementBalance)}
                      </span>
                      <span className="mt-0.5 block h-1 rounded-full bg-rule overflow-hidden">
                        <span
                          className="block h-full bg-ink"
                          style={{ width: `${cycle.minimumDue > 0 ? Math.min(100, Math.round((cyclePaid / cycle.minimumDue) * 100)) : 100}%` }}
                        />
                      </span>
                    </button>
                  ) : (
                    <button
                      onClick={() => setStmtDebt(d)}
                      className="mt-1 text-xs font-semibold text-ink border border-ink rounded-full px-4 min-h-11 inline-flex items-center"
                    >Enter statement</button>
                  )}
                </div>
              )}
              <div className="mb-2">
                {minEditId === d.id ? (
                  <div className="flex items-center gap-1.5">
                    <div className="flex items-center border border-stone-300 rounded-lg px-2 min-h-11 text-sm">
                      <span className="text-ink-2">₱</span>
                      <input
                        type="number" inputMode="decimal" autoFocus placeholder="min"
                        value={minValue} onChange={(e) => setMinValue(e.target.value)}
                        className="w-16 outline-none tabular-nums ml-0.5"
                      />
                    </div>
                    <button
                      onClick={() => saveMin(d.id)}
                      className="text-xs font-semibold text-manila bg-ink rounded-lg px-4 min-h-11"
                    >
                      Save
                    </button>
                    <button
                      onClick={() => { setMinEditId(null); setMinValue(""); }}
                      className="text-xs font-medium text-stone-500 bg-stone-100 rounded-lg px-4 min-h-11"
                    >
                      Cancel
                    </button>
                  </div>
                ) : d.minimum != null ? (
                  <button
                    onClick={() => { setMinEditId(d.id); setMinValue(String(d.minimum)); }}
                    className="inline-flex items-center gap-1.5 text-xs text-stone-600 bg-stone-100 rounded-full pl-3 pr-3 min-h-11"
                  >
                    Min {peso(d.minimum)}
                    <span className="text-ink font-semibold underline underline-offset-2">Edit</span>
                  </button>
                ) : (
                  <button
                    onClick={() => { setMinEditId(d.id); setMinValue(""); }}
                    className="text-xs font-semibold text-ink border border-ink rounded-full px-4 min-h-11 inline-flex items-center"
                  >
                    + Set minimum
                  </button>
                )}
              </div>
              {payments
                .filter((p) => p.debtId === d.id && p.monthKey === thisMonth)
                .map((p) => (
                  <div key={p.id} className="flex items-center justify-between text-xs text-stone-500">
                    <span>Paid {peso(p.amount)} · cutoff {p.cutoff}</span>
                    <button
                      onClick={() => void undoDebtPayment(d.id, p.id, p.amount)}
                      className="text-marker-red-text font-semibold inline-flex items-center min-h-11 px-2 -mr-2"
                    >
                      Undo
                    </button>
                  </div>
                ))}
              <div className="flex items-center justify-between">
                <span className="text-[12px] leading-4 font-semibold px-2 py-0.5 rounded-full border border-rule text-ink-2">
                  {label(d.channel)}
                </span>
                <span className="flex items-center gap-3">
                  {d.currentBalance <= 0 && (
                    <button onClick={() => void updateDebt(d.id, { active: false })} className="text-xs font-semibold text-ink underline underline-offset-2 inline-flex items-center min-h-11 px-2 -mx-2">
                      Archive
                    </button>
                  )}
                  <button onClick={() => setPayDebt(d)} className="text-xs font-semibold text-ink underline underline-offset-2 inline-flex items-center min-h-11 px-2 -mx-2">
                    Log payment
                  </button>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      {cleared.length > 0 && (
        <div className="mt-4">
          <button
            onClick={() => setShowCleared((v) => !v)}
            className="w-full min-h-11 bg-manila rounded-xl border border-rule shadow-card px-4 py-3 flex items-center justify-between text-sm"
          >
            <span className="font-semibold text-stone-500">Cleared · {cleared.length}</span>
            <span className="text-stone-500">{showCleared ? <ChevronDownIcon /> : <ChevronRightIcon />}</span>
          </button>
          {showCleared && (
            <ul className="mt-2 flex flex-col gap-2">
              {cleared.map((d) => (
                <li key={d.id} className="bg-manila rounded-xl border border-rule shadow-card px-4 py-3 flex items-center justify-between gap-2">
                  <span className="text-sm text-stone-500 flex items-center gap-2.5 min-w-0">
                    <ChannelIcon channel={String(d.channel)} initial={d.name.charAt(0).toUpperCase()} chipClass={chip(d.channel)} />
                    <span className="truncate">{d.name}</span>
                  </span>
                  <span className="flex items-center gap-3 shrink-0">
                    <span className="font-display text-sm tabular-nums text-ink-2">{peso(d.currentBalance)}</span>
                    <button onClick={() => void updateDebt(d.id, { active: true })} className="text-xs font-semibold text-ink underline underline-offset-2 inline-flex items-center min-h-11 px-2 -mx-2">
                      Unarchive
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {stmtDebt?.statementDay != null && (
        <StatementDialog
          debtName={stmtDebt.name}
          cycleKey={currentCycleKey(stmtDebt.statementDay, today)}
          defaultBalance={
            cycles.find((c) => c.debtId === stmtDebt.id && c.id === currentCycleKey(stmtDebt.statementDay!, today))?.statementBalance
            ?? stmtDebt.currentBalance
          }
          defaultMin={
            cycles.find((c) => c.debtId === stmtDebt.id && c.id === currentCycleKey(stmtDebt.statementDay!, today))?.minimumDue
            ?? stmtDebt.minimum ?? 0
          }
          onConfirm={(bal, min) => {
            const key = currentCycleKey(stmtDebt.statementDay!, today);
            const dates = cycleDates(stmtDebt.statementDay!, stmtDebt.dueDay ?? stmtDebt.statementDay!, key);
            void setDebtCycle(stmtDebt.id, key, { ...dates, statementBalance: bal, minimumDue: min }).catch((err) => {
              console.error(err);
              showToast("Statement didn't save — check connection");
            });
            setStmtDebt(null);
          }}
          onCancel={() => setStmtDebt(null)}
        />
      )}
      {payDebt && (
        <ConfirmPayDialog
          debtName={payDebt.name}
          currentBalance={payDebt.currentBalance}
          defaultAmount={payDebt.currentBalance}
          onConfirm={(amt) => {
            void logDebtPayment(payDebt.id, amt, currentMonthKey(), cutoffForDueDay(payDebt.dueDay)).catch((err) => {
              console.error(err);
              showToast("Payment didn't save — check connection");
            });
            setPayDebt(null);
          }}
          onCancel={() => setPayDebt(null)}
        />
      )}
      </main>
    </>
  );
}
