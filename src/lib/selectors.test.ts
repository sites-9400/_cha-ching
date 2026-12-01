import { describe, expect, it } from "vitest";
import { addMonths } from "./format";
import {
  activeLines,
  cutoffSummary,
  debtTotals,
  myCardDebt,
  envelopeSpent,
  focusCutoff,
  groupSpent,
  generateMonthLines,
  isCutoffClosed,
  monthExpenses,
  projectDebtFreeMonth,
  unplannedForCutoff,
} from "./selectors";
import type { Debt, EventItem, Expense, Income, MonthLine, TemplateLine } from "./types";

const mk = (
  name: string,
  amount: number,
  cutoff: 1 | 2,
  status: MonthLine["status"] = "",
): MonthLine => ({
  id: name,
  name,
  amount,
  channel: "CIMB",
  cutoff,
  order: 0,
  status,
  oneOff: false,
});

const incomes: Income[] = [
  { id: "c13", name: "Crunchy 13th", amount: 60600, day: 13, cutoff: 1 },
  { id: "p25", name: "PHP 25th", amount: 51000, day: 25, cutoff: 2 },
  { id: "c29", name: "Crunchy 29th", amount: 60600, day: 29, cutoff: 2 },
];

// July 1st-cutoff template lines (spec seed data)
const cut1: MonthLine[] = [
  mk("Allowance", 10000, 1, "PAID"),
  mk("Tithes", 5000, 1),
  mk("Subscriptions", 2277, 1),
  mk("Gemini", 167, 1),
  mk("Shopping Fund", 2000, 1),
];

describe("cutoffSummary", () => {
  it("computes income, planned, ticked and surplus for cutoff 1", () => {
    const s = cutoffSummary(cut1, incomes, 1);
    expect(s.income).toBe(60600);
    expect(s.planned).toBe(19444);
    expect(s.ticked).toBe(10000); // only Allowance is PAID
    expect(s.surplus).toBe(60600 - 19444); // 41156
  });

  it("cutoff 2 income combines both paydays", () => {
    const s = cutoffSummary([], incomes, 2);
    expect(s.income).toBe(111600);
    expect(s.surplus).toBe(111600);
  });
});

const debts: Debt[] = [
  { id: "revi", name: "REVI", startingBalance: 17265, currentBalance: 17265, payoffOrder: 1, channel: "CIMB", isBNPL: false, active: true },
  { id: "classic", name: "RCBC Classic", startingBalance: 6337, currentBalance: 6337, payoffOrder: 2, channel: "RCBC", isBNPL: false, active: true },
  { id: "gold", name: "RCBC Gold", startingBalance: 44871, currentBalance: 44871, payoffOrder: 3, channel: "RCBC", isBNPL: false, active: true },
  { id: "landers", name: "Landers", startingBalance: 49923, currentBalance: 49923, payoffOrder: 4, channel: "MAYA", isBNPL: false, active: true },
  { id: "ew", name: "EastWest", startingBalance: 98824, currentBalance: 98824, payoffOrder: 5, channel: "MARIBANK", isBNPL: false, active: true },
  { id: "laptop", name: "EW Laptop", startingBalance: 51995, currentBalance: 51995, payoffOrder: 6, channel: "MARIBANK", isBNPL: true, active: true },
];

describe("debtTotals", () => {
  it("separates blitz debt (excl BNPL) from total", () => {
    const t = debtTotals(debts);
    expect(t.total).toBe(269215);
    expect(t.blitz).toBe(217220);
  });
});

describe("myCardDebt", () => {
  const ids = { bruno: "bruno", brunoMyShare: 1 / 6, laptop: "laptop", land: "land" };
  const d = (id: string, bal: number, isBNPL: boolean, extra: object = {}) =>
    ({ id, name: id, startingBalance: bal, currentBalance: bal, payoffOrder: 1, channel: "MARIBANK", isBNPL, active: true, ...extra });
  it("keeps only my card + installment debt", () => {
    const t = myCardDebt([
      d("ew", 1000, false),
      d("china", 600, false, { othersOwe: 400 }),
      d("mini", 300, true),
      d("bruno", 600, true),
      d("laptop", 500, true),
      d("land", 9000, true),
      d("old", 777, false, { active: false }),
    ] as never, ids);
    expect(t.cards).toBe(1200);
    expect(t.installments).toBe(400); // 300 + 600 - 500 friends
    expect(t.mine).toBe(1600);
    expect(t.friendsBruno).toBe(500);
    expect(t.othersOwe).toBe(400);
    expect(t.laptop).toBe(500);
    expect(t.land).toBe(9000);
  });
});

describe("projectDebtFreeMonth", () => {
  it("divides blitz debt by monthly paydown, ceiling", () => {
    // 217220 / 90164 = 2.41 → 3 months from July → paydowns land Jul, Aug, Sep
    expect(projectDebtFreeMonth(debts, 90164, "2026-07")).toBe("2026-09");
  });
  it("returns fromMonth when no blitz debt remains", () => {
    const clear = debts.map((d) => (d.isBNPL ? d : { ...d, currentBalance: 0 }));
    expect(projectDebtFreeMonth(clear, 90164, "2026-07")).toBe("2026-07");
  });
});

describe("generateMonthLines", () => {
  const template: TemplateLine[] = [
    { id: "t1", name: "Rent", amount: 10000, channel: "RCBC", cutoff: 2, order: 1 },
  ];
  const events: EventItem[] = [
    { id: "e1", name: "Iloilo trip", amount: 20000, month: "2026-08" },
    { id: "e2", name: "Mama bday", amount: 5000, month: "2026-09" },
  ];
  it("copies template with blank status and appends the month's events as one-offs", () => {
    const lines = generateMonthLines(template, events, "2026-08");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ name: "Rent", status: "", oneOff: false });
    expect(lines[1]).toMatchObject({ name: "Iloilo trip", amount: 20000, oneOff: true, cutoff: 2 });
  });
  it("excludes events from other months", () => {
    const lines = generateMonthLines(template, events, "2026-09");
    expect(lines.map((l) => l.name)).toEqual(["Rent", "Mama bday"]);
  });
  it("honors an event's chosen cutoff, defaulting to 2 when unset", () => {
    const evs: EventItem[] = [
      { id: "c1", name: "Payday bonus spend", amount: 3000, month: "2026-08", cutoff: 1 },
      { id: "c2", name: "Rent-week trip", amount: 4000, month: "2026-08" }, // no cutoff → 2
    ];
    const lines = generateMonthLines([], evs, "2026-08");
    expect(lines.find((l) => l.name === "Payday bonus spend")).toMatchObject({ cutoff: 1 });
    expect(lines.find((l) => l.name === "Rent-week trip")).toMatchObject({ cutoff: 2 });
  });
  it("carries an event's debtId onto the generated line", () => {
    const evs: EventItem[] = [
      { id: "d1", name: "Extra debt payment", amount: 5000, month: "2026-08", debtId: "revi" },
    ];
    const lines = generateMonthLines([], evs, "2026-08");
    expect(lines.find((l) => l.name === "Extra debt payment")).toMatchObject({ debtId: "revi" });
  });
  it("omits the debtId key entirely when the event has none (Firestore rejects literal undefined)", () => {
    const evs: EventItem[] = [
      { id: "d2", name: "No debt link", amount: 1000, month: "2026-08" },
    ];
    const lines = generateMonthLines([], evs, "2026-08");
    const line = lines.find((l) => l.name === "No debt link")!;
    expect("debtId" in line).toBe(false);
  });
  it("carries an event's debtSplits onto the generated line", () => {
    const evs: EventItem[] = [
      {
        id: "s1", name: "EastWest installments", amount: 10693.25, month: "2026-08",
        debtSplits: [{ debtId: "ew-inst-bizfuse-919", amount: 918.92 }, { debtId: "ew-inst-instacash-1453", amount: 1453.33 }],
      },
    ];
    const lines = generateMonthLines([], evs, "2026-08");
    expect(lines.find((l) => l.name === "EastWest installments")).toMatchObject({
      debtSplits: [{ debtId: "ew-inst-bizfuse-919", amount: 918.92 }, { debtId: "ew-inst-instacash-1453", amount: 1453.33 }],
    });
  });
  it("omits the debtSplits key entirely when the event has none or an empty array", () => {
    const evs: EventItem[] = [
      { id: "s2", name: "No splits", amount: 500, month: "2026-08" },
      { id: "s3", name: "Empty splits", amount: 500, month: "2026-08", debtSplits: [] },
    ];
    const lines = generateMonthLines([], evs, "2026-08");
    expect("debtSplits" in lines.find((l) => l.name === "No splits")!).toBe(false);
    expect("debtSplits" in lines.find((l) => l.name === "Empty splits")!).toBe(false);
  });
});

describe("addMonths", () => {
  it("crosses year boundaries", () => {
    expect(addMonths("2026-11", 3)).toBe("2027-02");
  });
});

describe("isCutoffClosed", () => {
  it("is false for a cutoff with no lines", () => {
    expect(isCutoffClosed([], 1)).toBe(false);
  });
  it("is false while any line is unticked", () => {
    expect(isCutoffClosed([mk("a", 100, 1, "PAID"), mk("b", 100, 1)], 1)).toBe(false);
  });
  it("is true when every line is ticked (any non-blank status)", () => {
    expect(
      isCutoffClosed([mk("a", 100, 1, "PAID"), mk("b", 100, 1, "SENT"), mk("c", 100, 1, "TRANSFERRED")], 1),
    ).toBe(true);
  });
  it("ignores the other cutoff's lines", () => {
    const lines = [mk("a", 100, 1, "PAID"), mk("b", 100, 2)];
    expect(isCutoffClosed(lines, 1)).toBe(true);
    expect(isCutoffClosed(lines, 2)).toBe(false);
  });
});

describe("focusCutoff", () => {
  const bothOpen = [mk("a", 100, 1), mk("b", 100, 2)];
  const cutoff2Closed = [mk("a", 100, 1), mk("b", 100, 2, "PAID")];
  const bothClosed = [mk("a", 100, 1, "PAID"), mk("b", 100, 2, "PAID")];

  it("day 15 (in cutoff 1's window) focuses cutoff 1 when both are open", () => {
    expect(focusCutoff(bothOpen, 15)).toBe(1);
  });

  it("day 29 (outside cutoff 1's window) focuses cutoff 2 when both are open", () => {
    expect(focusCutoff(bothOpen, 29)).toBe(2);
  });

  it("falls back to cutoff 1 when the date-current cutoff 2 is closed", () => {
    expect(focusCutoff(cutoff2Closed, 29)).toBe(1);
  });

  it("returns null when both cutoffs are closed", () => {
    expect(focusCutoff(bothClosed, 29)).toBeNull();
  });

  it("day 5 belongs to cutoff 2 (1-12 rolls to cutoff 2)", () => {
    expect(focusCutoff(bothOpen, 5)).toBe(2);
  });
});

const env = (id: string, cutoff: 1 | 2, amount: number, status: MonthLine["status"] = ""): MonthLine =>
  ({ ...mk(id, amount, cutoff, status), isEnvelope: true });
const exp = (amount: number, date: string, envelopeLineId?: string) =>
  ({ amount, date, ...(envelopeLineId ? { envelopeLineId } : {}) });

describe("envelopeSpent", () => {
  it("sums only this month's expenses linked to the line", () => {
    const expenses = [
      exp(100, "2026-07-05T10:00:00.000Z", "allow"),
      exp(50, "2026-07-20T10:00:00.000Z", "allow"),
      exp(999, "2026-06-30T10:00:00.000Z", "allow"), // other month
      exp(70, "2026-07-06T10:00:00.000Z", "other"),  // other envelope
      exp(40, "2026-07-07T10:00:00.000Z"),           // unplanned
    ];
    expect(envelopeSpent(expenses, "2026-07", "allow")).toBe(150);
  });
});

describe("unplannedForCutoff", () => {
  // "allow" is TICKED (money on hand → its 1,000 budget is live); filler lines keep both cutoffs open.
  const openLines = [env("allow", 1, 1000, "PAID"), mk("misc", 50, 1), mk("rent", 100, 2)];

  it("attributes envelope-less expenses by day rule when cutoffs are open", () => {
    const expenses = [
      exp(100, "2026-07-15T10:00:00.000Z"), // day 15 → cutoff 1
      exp(200, "2026-07-28T10:00:00.000Z"), // day 28 → cutoff 2
      exp(300, "2026-07-05T10:00:00.000Z"), // day 5  → cutoff 2
    ];
    expect(unplannedForCutoff(expenses, "2026-07", 1, openLines)).toBe(100);
    expect(unplannedForCutoff(expenses, "2026-07", 2, openLines)).toBe(500);
  });

  it("never counts record-only expenses (receipt-email history)", () => {
    const expenses = [
      { ...exp(100, "2026-07-15T10:00:00.000Z"), recordOnly: true },
      { ...exp(200, "2026-07-28T10:00:00.000Z"), recordOnly: true },
      exp(300, "2026-07-05T10:00:00.000Z"),
    ];
    expect(unplannedForCutoff(expenses, "2026-07", 1, openLines)).toBe(0);
    expect(unplannedForCutoff(expenses, "2026-07", 2, openLines)).toBe(300);
  });

  it("excludes envelope-linked expenses from unplanned", () => {
    const expenses = [exp(100, "2026-07-15T10:00:00.000Z", "allow")];
    expect(unplannedForCutoff(expenses, "2026-07", 1, openLines)).toBe(0);
  });

  it("counts only the envelope's overspend excess, in the envelope's cutoff", () => {
    const expenses = [
      exp(900, "2026-07-15T10:00:00.000Z", "allow"),
      exp(400, "2026-07-16T10:00:00.000Z", "allow"),
    ];
    // spent 1300 of 1000 → 300 excess charged to cutoff 1
    expect(unplannedForCutoff(expenses, "2026-07", 1, openLines)).toBe(300);
    expect(unplannedForCutoff(expenses, "2026-07", 2, openLines)).toBe(0);
  });

  it("treats an orphaned envelopeLineId as unplanned", () => {
    const expenses = [exp(100, "2026-07-15T10:00:00.000Z", "deleted-line")];
    expect(unplannedForCutoff(expenses, "2026-07", 1, openLines)).toBe(100);
  });

  it("rolls date-attributed expenses off a closed cutoff onto the open one", () => {
    const lines = [mk("a", 100, 1, "PAID"), mk("b", 100, 2)];
    const expenses = [exp(100, "2026-07-15T10:00:00.000Z")]; // day 15 → cutoff 1, but 1 is closed
    expect(unplannedForCutoff(expenses, "2026-07", 1, lines)).toBe(0);
    expect(unplannedForCutoff(expenses, "2026-07", 2, lines)).toBe(100);
  });

  it("reduces nothing when both cutoffs are closed (tracking-only)", () => {
    const lines = [mk("a", 100, 1, "PAID"), mk("b", 100, 2, "SENT")];
    const expenses = [exp(100, "2026-07-15T10:00:00.000Z")];
    expect(unplannedForCutoff(expenses, "2026-07", 1, lines)).toBe(0);
    expect(unplannedForCutoff(expenses, "2026-07", 2, lines)).toBe(0);
  });

  it("ignores other months", () => {
    expect(unplannedForCutoff([exp(100, "2026-06-15T10:00:00.000Z")], "2026-07", 1, openLines)).toBe(0);
  });

  it("excludes savings-funded expenses from free cash entirely", () => {
    const expenses = [{ amount: 5000, date: "2026-07-15T10:00:00.000Z", fundedBySavings: true }];
    expect(unplannedForCutoff(expenses, "2026-07", 1, openLines)).toBe(0);
    expect(unplannedForCutoff(expenses, "2026-07", 2, openLines)).toBe(0);
  });

  it("excludes card-paid expenses from free cash entirely", () => {
    const expenses = [{ amount: 5000, date: "2026-07-15T10:00:00.000Z", paidWithDebtId: "rcbc" }];
    expect(unplannedForCutoff(expenses, "2026-07", 1, openLines)).toBe(0);
    expect(unplannedForCutoff(expenses, "2026-07", 2, openLines)).toBe(0);
  });

  it("an UNTICKED envelope line offers no budget yet — its spending is all excess", () => {
    const lines = [env("allow", 1, 1000), mk("misc", 50, 1), mk("rent", 100, 2)]; // allow not ticked
    const expenses = [exp(300, "2026-07-15T10:00:00.000Z", "allow")];
    expect(unplannedForCutoff(expenses, "2026-07", 1, lines)).toBe(300);
    expect(unplannedForCutoff(expenses, "2026-07", 2, lines)).toBe(0);
  });
});

describe("budget groups", () => {
  // Allowance pool: 10,000 (cutoff 1) + 5,750 + 5,750 (cutoff 2) = 21,500 when fully ticked.
  const grouped = (id: string, cutoff: 1 | 2, amount: number, status: MonthLine["status"] = "PAID"): MonthLine =>
    ({ ...mk(id, amount, cutoff, status), isEnvelope: true, budgetGroup: "Allowance" });
  // Unticked fillers keep both cutoffs open.
  const fillers = [mk("misc1", 50, 1), mk("misc2", 50, 2)];
  const pool = [grouped("allow", 1, 10000), grouped("allow-1", 2, 5750), grouped("allow-2", 2, 5750), ...fillers];
  const gexp = (amount: number, date: string) => ({ amount, date, budgetGroup: "Allowance" });

  it("groupSpent sums group-tagged AND member-line-tagged expenses this month", () => {
    const expenses = [
      gexp(1000, "2026-07-05T10:00:00.000Z"),
      exp(500, "2026-07-06T10:00:00.000Z", "allow-1"), // legacy per-line tag counts too
      gexp(999, "2026-06-05T10:00:00.000Z"),           // other month
      exp(70, "2026-07-07T10:00:00.000Z", "other"),
    ];
    expect(groupSpent(expenses, "2026-07", "Allowance", pool)).toBe(1500);
  });

  it("group-funded expenses never hit free cash while within the pool", () => {
    const expenses = [gexp(20000, "2026-07-15T10:00:00.000Z")];
    expect(unplannedForCutoff(expenses, "2026-07", 1, pool)).toBe(0);
    expect(unplannedForCutoff(expenses, "2026-07", 2, pool)).toBe(0);
  });

  it("group overspend excess charges once, to the group's latest cutoff", () => {
    const expenses = [gexp(23000, "2026-07-15T10:00:00.000Z")]; // 1,500 over the 21,500 pool
    expect(unplannedForCutoff(expenses, "2026-07", 1, pool)).toBe(0);
    expect(unplannedForCutoff(expenses, "2026-07", 2, pool)).toBe(1500);
  });

  it("expenses tagged to a nonexistent group count as unplanned", () => {
    const expenses = [{ amount: 100, date: "2026-07-15T10:00:00.000Z", budgetGroup: "Ghost" }];
    expect(unplannedForCutoff(expenses, "2026-07", 1, pool)).toBe(100);
  });

  it("grouped lines are excluded from per-line excess (no double count)", () => {
    // 12,000 tagged to the single grouped line "allow" (10,000): within the 21,500 pool → no excess anywhere.
    const expenses = [exp(12000, "2026-07-15T10:00:00.000Z", "allow")];
    expect(unplannedForCutoff(expenses, "2026-07", 1, pool)).toBe(0);
    expect(unplannedForCutoff(expenses, "2026-07", 2, pool)).toBe(0);
  });

  it("only TICKED member lines fund the pool — unticked ones don't count yet", () => {
    // Only the 10,000 cutoff-1 line is ticked; the two 5,750s aren't on hand yet.
    const partial = [
      grouped("allow", 1, 10000, "PAID"),
      grouped("allow-1", 2, 5750, ""),
      grouped("allow-2", 2, 5750, ""),
      ...fillers,
    ];
    const within = [gexp(9000, "2026-07-15T10:00:00.000Z")];
    expect(unplannedForCutoff(within, "2026-07", 1, partial)).toBe(0);
    expect(unplannedForCutoff(within, "2026-07", 2, partial)).toBe(0);
    const over = [gexp(12000, "2026-07-15T10:00:00.000Z")]; // 2,000 past the funded 10,000
    expect(unplannedForCutoff(over, "2026-07", 1, partial)).toBe(0);
    expect(unplannedForCutoff(over, "2026-07", 2, partial)).toBe(2000);
  });
});

describe("activeLines", () => {
  it("drops lines flagged skipped", () => {
    const rows = activeLines([mk("a", 0, 1), { ...mk("b", 0, 1), skipped: true }]);
    expect(rows.map((l) => l.id)).toEqual(["a"]);
  });

  it("keeps lines with skipped false or the field absent", () => {
    const rows = activeLines([mk("a", 0, 1), { ...mk("b", 0, 1), skipped: false }]);
    expect(rows.map((l) => l.id)).toEqual(["a", "b"]);
  });

  it("lets a cutoff close when its only unticked line is skipped", () => {
    const lines = [mk("a", 0, 1, "PAID"), { ...mk("b", 0, 1), skipped: true }];
    expect(isCutoffClosed(lines, 1)).toBe(false);
    expect(isCutoffClosed(activeLines(lines), 1)).toBe(true);
  });
});

describe("cutoffSummary with income routed to savings", () => {
  const incomes = [
    { id: "sal", name: "Salary", amount: 25000, day: 13, cutoff: 1 as const },
    { id: "gig", name: "Side gig", amount: 5000, day: 20, cutoff: 1 as const, toSavings: true },
  ];

  it("counts a toSavings income in both income and planned, leaving surplus unchanged", () => {
    const withFlag = cutoffSummary([], incomes, 1);
    expect(withFlag.income).toBe(30000);
    expect(withFlag.planned).toBe(5000);
    expect(withFlag.surplus).toBe(25000);

    const withoutGig = cutoffSummary([], [incomes[0]], 1);
    expect(withFlag.surplus).toBe(withoutGig.surplus);
  });

  it("counts a received toSavings income in ticked so the bar can reach 100%", () => {
    expect(cutoffSummary([], incomes, 1, { gig: true }).ticked).toBe(5000);
    expect(cutoffSummary([], incomes, 1, { gig: false }).ticked).toBe(0);
    expect(cutoffSummary([], incomes, 1).ticked).toBe(0);
  });

  it("leaves a normal income untouched by the received parameter", () => {
    const s = cutoffSummary([], [incomes[0]], 1, { sal: true });
    expect(s).toMatchObject({ income: 25000, planned: 0, ticked: 0, surplus: 25000 });
  });
});

describe("monthExpenses", () => {
  const e = (id: string, amount: number, date: string): Expense =>
    ({ id, amount, date, category: "Food", channel: "GCASH", note: "" });

  const july = [
    e("a", 100, "2026-07-05T10:00:00"),
    e("b", 250, "2026-07-29T10:00:00"),
    e("c", 40, "2026-07-17T10:00:00"),
  ];

  it("returns only expenses in the given month", () => {
    const { items } = monthExpenses([...july, e("x", 999, "2026-08-01T10:00:00")], "2026-07");
    expect(items.map((i) => i.id).sort()).toEqual(["a", "b", "c"]);
  });

  it("excludes adjacent months and the same month in another year", () => {
    const { items, total } = monthExpenses([
      ...july,
      e("prev", 500, "2026-06-30T10:00:00"),
      e("next", 500, "2026-08-01T10:00:00"),
      e("lastYear", 500, "2025-07-15T10:00:00"),
    ], "2026-07");
    expect(items).toHaveLength(3);
    expect(total).toBe(390);
  });

  it("sorts newest first", () => {
    expect(monthExpenses(july, "2026-07").items.map((i) => i.id)).toEqual(["b", "c", "a"]);
  });

  it("totals the filtered items, not the whole input", () => {
    const { total } = monthExpenses([...july, e("x", 10000, "2026-01-01T10:00:00")], "2026-07");
    expect(total).toBe(390);
  });

  it("returns an empty result for a month with no expenses", () => {
    expect(monthExpenses(july, "2026-09")).toEqual({ items: [], total: 0 });
  });
});
