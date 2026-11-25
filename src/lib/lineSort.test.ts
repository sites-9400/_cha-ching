import { describe, expect, it } from "vitest";
import { lineComparator, LINE_SORTS, parseLineSortKey, parsePaidFirst } from "./lineSort";
import type { Channel, LineStatus } from "./types";

const line = (name: string, order: number, status: LineStatus, channel: Channel = "CASH", amount = 100) =>
  ({ name, amount, channel, order, status });

describe("paid-first toggle", () => {
  it("puts ticked lines above unticked ones", () => {
    const rows = [line("a", 0, ""), line("b", 1, "PAID"), line("c", 2, "")];
    expect(rows.sort(lineComparator("order", true)).map((l) => l.name)).toEqual(["b", "a", "c"]);
  });

  it("treats every non-empty status as ticked", () => {
    const rows = [line("a", 0, ""), line("b", 1, "SENT"), line("c", 2, "RECEIVED"), line("d", 3, "TRANSFERRED")];
    expect(rows.sort(lineComparator("order", true)).map((l) => l.name)).toEqual(["b", "c", "d", "a"]);
  });

  it("keeps manual order within each group by default", () => {
    const rows = [line("late", 5, "PAID"), line("early", 1, "PAID"), line("u2", 4, ""), line("u1", 2, "")];
    expect(rows.sort(lineComparator("order", true)).map((l) => l.name)).toEqual(["early", "late", "u1", "u2"]);
  });

  it("combines with channel: paid first, then each group by channel", () => {
    const rows = [
      line("u-maya", 0, "", "MAYA"), line("p-maya", 1, "PAID", "MAYA"), line("u-cimb", 2, "", "CIMB"),
      line("p-cimb", 3, "PAID", "CIMB"), line("u-mari", 4, "", "MARIBANK"),
    ];
    expect(rows.sort(lineComparator("channel", true)).map((l) => l.name))
      .toEqual(["p-cimb", "p-maya", "u-cimb", "u-mari", "u-maya"]);
  });

  it("combines with amount", () => {
    const rows = [line("u-small", 0, "", "CASH", 10), line("p-small", 1, "PAID", "CASH", 5), line("u-big", 2, "", "CASH", 99)];
    expect(rows.sort(lineComparator("amount", true)).map((l) => l.name)).toEqual(["p-small", "u-big", "u-small"]);
  });

  it("off = the plain sort, paid status ignored", () => {
    const rows = [line("u-b", 0, "", "MAYA"), line("p-a", 1, "PAID", "MAYA"), line("u-a", 2, "", "CIMB")];
    expect(rows.sort(lineComparator("channel", false)).map((l) => l.name)).toEqual(["u-a", "u-b", "p-a"]);
  });
});

describe("parseLineSortKey", () => {
  it("passes through every known key", () => {
    for (const s of LINE_SORTS) expect(parseLineSortKey(s.key)).toBe(s.key);
  });

  it("falls back to order for garbage, null, or the old 'paid' key", () => {
    expect(parseLineSortKey("bogus")).toBe("order");
    expect(parseLineSortKey(null)).toBe("order");
    expect(parseLineSortKey("")).toBe("order");
    expect(parseLineSortKey("paid")).toBe("order");
  });
});

describe("parsePaidFirst", () => {
  it("reads the stored flag", () => {
    expect(parsePaidFirst("1", null)).toBe(true);
    expect(parsePaidFirst("0", "paid")).toBe(false);
    expect(parsePaidFirst(null, "channel")).toBe(false);
  });

  it("migrates the old single-choice 'Paid first' sort to the toggle", () => {
    expect(parsePaidFirst(null, "paid")).toBe(true);
  });
});
