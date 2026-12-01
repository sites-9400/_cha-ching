export type BuiltinChannel =
  | "CIMB" | "GCASH" | "MARIBANK" | "MAYA" | "RCBC"
  | "RCBC CREDIT" | "CASH" | "WISE" | "RCBC SAVINGS"
  | "LANDBANK" | "UNIONBANK";

/** A payment channel / account. Built-ins are known literals; custom accounts
 *  (added in Settings) are any other string. The `& {}` keeps literal
 *  autocomplete while still accepting arbitrary custom names. */
export type Channel = BuiltinChannel | (string & {});

export type LineStatus = "" | "PAID" | "RECEIVED" | "TRANSFERRED" | "SENT";

/** A custom account or a number/color override for a built-in, stored in Firestore. */
export interface Account {
  id: string;
  name: string;
  number?: string;
  color?: string; // palette key (custom accounts only); built-ins use their fixed chip
}

/** One debt's share of a line's payment, used when a single line pays several debts. */
export interface DebtSplit { debtId: string; amount: number }

/** User-assignable spending category for a planned line (drives "Where it goes"). */
export type LineGroup = "home" | "family" | "allowance" | "cards" | "subscriptions" | "health" | "giving" | "school" | "travel" | "savings" | "other";

export interface TemplateLine {
  id: string;
  name: string;
  amount: number;
  channel: Channel;
  cutoff: 1 | 2;
  order: number;
  debtId?: string;
  // When present and non-empty, debtSplits takes precedence over debtId: ticking the
  // line logs one payment per split instead of a single payment to debtId.
  debtSplits?: DebtSplit[];
  isEnvelope?: boolean; // Quick Add spending can draw from this line instead of free cash
  budgetGroup?: string; // envelope lines sharing a group name form ONE combined budget ("" ≡ none)
  group?: LineGroup; // spending category; see lineGroups.ts resolveGroup for precedence
}

export interface MonthLine extends TemplateLine {
  status: LineStatus;
  paidDate?: string; // ISO date
  oneOff: boolean;
  overridden?: boolean; // inline-edited for this month; template sync must not clobber it
  skipped?: boolean; // removed from THIS month only; hidden from the view and all money math
}

export interface Income {
  id: string;
  name: string;
  amount: number;
  day: number; // 13 | 25 | 29
  cutoff: 1 | 2;
  toSavings?: boolean; // received money goes to savings, not spendable cash
  oneOff?: boolean; // month one-off (lives in months/{key}/incomes); template incomes lack it
}

export interface Debt {
  id: string;
  name: string;
  startingBalance: number;
  currentBalance: number;
  dueDay?: number;
  statementDay?: number; // credit cards: day the statement cuts; enables cycle tracking
  minimum?: number;
  creditLimit?: number; // for credit cards — remaining credit = creditLimit − currentBalance
  payoffOrder: number;
  channel: Channel;
  isBNPL: boolean;
  active: boolean;
  installments?: number; // installment plans: total number of payments (e.g. 12)
  amortization?: number; // installment plans: amount per payment; paid count = installments − balance/amortization
  openedMonth?: string; // "YYYY-MM": when the loan/installment/new card debt was taken on
  openedAmount?: number; // principal financed; falls back to startingBalance when absent
  othersOwe?: number; // part of currentBalance that other people owe (e.g. Alysson + Joela on Chinabank); not mine
}

/** A card charge (or credit, if negative) imported from a statement. Record only:
 *  never changes any debt balance; written by scripts, not the app. */
export interface StatementCharge {
  id: string;
  debtId: string;
  date: string;     // "YYYY-MM-DD"
  monthKey: string; // "YYYY-MM" of date
  amount: number;   // positive charge, negative credit/refund
  note: string;
  source: "statement";
  statement: string; // e.g. "eastwest-2026-08"
  category?: string; // filled by the overseer's statement_rows from the merchant name
}

/** One credit-card statement cycle, stored at debts/{id}/cycles/{YYYY-MM}
 *  (key = the statement's month). */
export interface DebtCycle {
  id: string;              // "YYYY-MM" cycle key
  debtId?: string;         // injected by useCollectionGroup
  statementDate: string;   // "YYYY-MM-DD"
  dueDate: string;         // "YYYY-MM-DD"
  statementBalance: number;
  minimumDue: number;
}

export interface EventItem {
  id: string;
  name: string;
  amount: number;
  month: string; // "YYYY-MM"
  cutoff?: 1 | 2; // which cutoff the one-off lands in; defaults to 2
  channel?: Channel;
  note?: string;
  debtId?: string; // ticking the generated line PAID logs a payment to this debt
  // When present and non-empty, debtSplits takes precedence over debtId: ticking the
  // generated line logs one payment per split instead of a single payment to debtId.
  debtSplits?: DebtSplit[];
}

export interface SinkingFund {
  id: string;
  name: string;
  monthlyDeposit: number;
  releaseMonths: number[]; // e.g. [3, 6, 9, 12]
  balance: number;
}

/** One deliberate movement of savings. `amount` is always positive; `direction`
 *  carries the sign. Written together with the balance increment, so the balance
 *  always has a history that explains it. */
export interface SavingsMove {
  id: string;
  amount: number;
  direction: "in" | "out";
  source: string;    // free text — "Side gig", "Correction", an income's name
  date: string;      // ISO
  incomeId?: string; // set when created by ticking a toSavings income…
  monthKey?: string; // …together these locate the move to reverse on untick
}

export interface Category { id: string; name: string; order: number; budget?: number }

/** An individually-tracked recurring service (Netflix, iCloud, …). Informational
 *  registry only — does not create month lines or affect money math. */
export interface Subscription {
  id: string;
  name: string;
  amount: number;
  channel?: Channel;
  note?: string;
}

export interface Meta {
  savingsBalance: number;
  savingsFloor: number;
  currency: string;
  incomeChannel?: string; // account where salary lands; netted out of the send calculator
}

export interface ExpenseInput {
  amount: number; category: string; channel: string; note: string; date: string;
  envelopeLineId?: string; // month line the spending draws from; absent = unplanned
  fundedBySavings?: boolean; // paid from savings — skips cutoff math, deducts savingsBalance
  budgetGroup?: string; // budget-group pool the spending draws from (e.g. "Allowance")
  paidWithDebtId?: string; // charged to this debt — skips cutoff math, grows currentBalance
  recordOnly?: boolean; // logged from a receipt email for history only — never touches cutoff cash, savings or debts
}

export interface Expense extends ExpenseInput {
  id: string;
  /** Display-only: a statement line shown on the calendar (never stored as an expense). */
  fromStatement?: boolean;
}
