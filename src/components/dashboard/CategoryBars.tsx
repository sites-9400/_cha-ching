import { useState } from "react";
import { addMonths, peso } from "../../lib/format";
import { categoryTotals } from "../../lib/stats";
import type { Category, Expense } from "../../lib/types";

/** The viewed month's unplanned spending by category (single-hue bars); tap to see notes.
 *  Categories with a monthly budget scale their bar to spent/budget and turn red past 100%. */
export default function CategoryBars(
  { expenses, monthKey, categories }: { expenses: Expense[]; monthKey: string; categories: Category[] },
) {
  const totals = categoryTotals(expenses, monthKey);
  const prevTotals = new Map(categoryTotals(expenses, addMonths(monthKey, -1)).map((t) => [t.category, t.total]));
  const [open, setOpen] = useState<string | null>(null);
  const max = totals.reduce((m, t) => Math.max(m, t.total), 0) || 1;
  const budgetOf = new Map(categories.map((c) => [c.name, c.budget]));

  return (
    <section className="bg-manila rounded-xl border border-rule shadow-card p-4">
      <h2 className="font-semibold text-sm mb-3">Spending by category</h2>
      {totals.length === 0 ? (
        <p className="text-xs text-ink-2">No spending logged in this month.</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {totals.map((t) => {
            const items = expenses
              .filter((e) => e.category === t.category && e.date.slice(0, 7) === monthKey)
              .sort((a, b) => b.date.localeCompare(a.date));
            const isOpen = open === t.category;
            const budget = budgetOf.get(t.category);
            const hasBudget = !!budget && budget > 0;
            const pct = hasBudget ? Math.min(100, (t.total / budget) * 100) : (t.total / max) * 100;
            const barColor = hasBudget && t.total > budget ? "bg-marker-red" : "bg-ink";
            const rightLabel = hasBudget ? `${peso(t.total)} of ${peso(budget)}` : peso(t.total);
            const prev = prevTotals.get(t.category);
            return (
              <li key={t.category}>
                <button onClick={() => setOpen(isOpen ? null : t.category)} className="w-full min-h-11 text-left">
                  <div className="flex items-center justify-between text-sm mb-1">
                    <span className="font-medium">{t.category}</span>
                    <span className="tabular-nums">
                      {rightLabel}
                      {prev != null && prev > 0 && (
                        <span className={`ml-1.5 text-xs ${t.total > prev ? "text-red-600" : "text-emerald-600"}`}>
                          {t.total > prev ? "↑" : "↓"}{Math.abs(Math.round(((t.total - prev) / prev) * 100))}%
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-stone-100 overflow-hidden">
                    <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                  </div>
                </button>
                {isOpen && (
                  <ul className="mt-1.5 mb-1 pl-2 flex flex-col gap-0.5">
                    {items.map((e) => (
                      <li key={e.id} className="flex items-center justify-between text-xs text-stone-500">
                        <span className="truncate">
                          {e.date.slice(5, 10)}{e.note ? ` · ${e.note}` : ""}
                        </span>
                        <span className="font-display tabular-nums shrink-0">{peso(e.amount)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
