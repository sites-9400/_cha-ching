import { describe, expect, it } from "vitest";
import { statementSpend } from "./statementSpend";
import type { StatementCharge } from "./types";

const sc = (id: string, date: string, amount: number, note = "GRAB (Credit Card Transaction)", category?: string): StatementCharge =>
  ({ id, debtId: "maribank-cc", date, monthKey: date.slice(0, 7), amount, note, source: "statement", statement: "maribank-cc-2026-11", category });

describe("statementSpend", () => {
  const debts = [{ id: "maribank-cc", channel: "MARIBANK" }] as never;

  it("turns statement lines into display-only, record-only calendar entries", () => {
    const [e] = statementSpend([sc("a", "2026-10-22", 1184, undefined, "Transport")], [], debts);
    expect(e).toMatchObject({ id: "sc-a", amount: 1184, category: "Transport", channel: "MARIBANK",
      note: "GRAB", date: "2026-10-22T12:00:00", recordOnly: true, fromStatement: true });
  });

  it("skips credits and lines already shown as an expense (PHP 1, 3 days, one-to-one)", () => {
    const out = statementSpend(
      [sc("a", "2026-10-22", 762), sc("b", "2026-10-22", 762), sc("c", "2026-10-15", -129.44)],
      [{ amount: 762.5, date: "2026-10-24T09:00:00" }], debts);
    expect(out.map((e) => e.id)).toEqual(["sc-b"]);
  });

  it("falls back to 'Card charge' when the line has no category", () => {
    expect(statementSpend([sc("a", "2026-10-22", 10)], [], debts)[0].category).toBe("Card charge");
  });
});
