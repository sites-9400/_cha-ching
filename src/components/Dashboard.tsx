import { useState } from "react";
import { useCollection } from "../hooks/useCollection";
import { useCollectionGroup } from "../hooks/useCollectionGroup";
import { useDoc } from "../hooks/useDoc";
import { currentMonthKey, localIso, monthIndex } from "../lib/clock";
import { peso } from "../lib/format";
import { categoriesCol, debtsCol, expensesCol, fundsCol, metaDoc, statementChargesCol } from "../lib/paths";
import { addSavingsMove } from "../lib/repo";
import { debtTotals } from "../lib/selectors";
import { debtCurve } from "../lib/stats";
import type { Category, Debt, Expense, Meta, SinkingFund, StatementCharge } from "../lib/types";
import { statementSpend } from "../lib/statementSpend";
import type { PaymentRec } from "./DebtPlan";
import HeaderBand from "./HeaderBand";
import SavingsMeter from "./dashboard/SavingsMeter";
import SavingsHistory from "./dashboard/SavingsHistory";
import SavingsMoveDialog from "./dashboard/SavingsMoveDialog";
import FundTiles from "./dashboard/FundTiles";
import CategoryBars from "./dashboard/CategoryBars";
import DebtCurveChart from "./dashboard/DebtCurveChart";
import ExpenseSearch from "./dashboard/ExpenseSearch";
import SpendingCalendar from "./dashboard/SpendingCalendar";

export default function Dashboard() {
  const debts = useCollection<Debt>(debtsCol());
  const payments = useCollectionGroup<PaymentRec>("payments");
  const funds = useCollection<SinkingFund>(fundsCol());
  const expenses = useCollection<Expense>(expensesCol());
  const categories = useCollection<Category>(categoriesCol());
  const meta = useDoc<Meta>(metaDoc());
  const statementCharges = useCollection<StatementCharge>(statementChargesCol());
  // Calendar + category bars show statement lines too (display-only, never doubled).
  const spending = [...expenses, ...statementSpend(statementCharges, expenses, debts)];
  const [movingSavings, setMovingSavings] = useState(false);

  // The calendar's month arrows drive the category bars too (Eve 2026-11-23:
  // "the spending category should change if i flip months").
  const [monthKey, setMonthKey] = useState(currentMonthKey());
  const { blitz } = debtTotals(debts);

  // Debt curve: payments against tracked (non-BNPL) debts only.
  const trackedIds = new Set(debts.filter((d) => !d.isBNPL).map((d) => d.id));
  const curve = debtCurve(blitz, payments.filter((p) => trackedIds.has(p.debtId)));

  return (
    <>
      <HeaderBand title="Savings balance" value={peso(meta?.savingsBalance ?? 0)} />
      <main className="p-4 flex flex-col gap-4">
      <SpendingCalendar expenses={spending} monthKey={monthKey} onMonthChange={setMonthKey} />

      <SavingsMeter
        balance={meta?.savingsBalance ?? 0}
        floor={meta?.savingsFloor ?? 0}
        onAdd={() => setMovingSavings(true)}
        onSave={(v) => {
          // A typed-over balance is a correction: record the delta so the
          // history still explains the number.
          const delta = v - (meta?.savingsBalance ?? 0);
          if (delta === 0) return;
          return addSavingsMove({
            amount: Math.abs(delta),
            direction: delta > 0 ? "in" : "out",
            source: "Correction",
            date: localIso(),
          });
        }}
      />

      <SavingsHistory expenses={expenses} />

      <DebtCurveChart points={curve} />

      <CategoryBars expenses={spending} monthKey={monthKey} categories={categories} />

      <ExpenseSearch expenses={expenses} />

      <FundTiles funds={funds} monthIndex={monthIndex(currentMonthKey())} />
      {movingSavings && <SavingsMoveDialog onClose={() => setMovingSavings(false)} />}
      </main>
    </>
  );
}
