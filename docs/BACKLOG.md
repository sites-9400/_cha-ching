# Cha-Ching — Open items

Canonical list of known-open work and owner actions. Update in place; a
fresh session should trust this file over conversation history. Specs for
everything shipped live in `docs/superpowers/specs/` (dated); git history is
the change log. Last updated: 2026-07-31 (TabBar bottom-reserve fix +
browsable month expenses, 15 green deploys, suite at 209 tests).

## Eve's offline actions (blocked on her)

- [ ] **First offsite backup:** `SEED_PIN=<pin> npm run backup` → writes a
  full JSON dump to `Dropbox/Personal Workspace/finances/cha-ching-backups/`.
  Repeat ~monthly (no scheduler wired up on purpose — PIN required).
- [ ] **Decide on `scripts/add-template-line.mjs`** (untracked, 2026-07-31):
  adds ONE template line without touching anything else, refuses to
  overwrite an existing id, computes `order` as last-in-its-cutoff. Written
  when the "+ Add line" button was unreachable; the line was added in-app
  instead once that was fixed. Keep it for future headless line adds, or
  delete it.
- [ ] **Firebase console (~5 min):** disable new sign-ups in Authentication;
  enable email enumeration protection. (Live Firestore rules VERIFIED identical
  to `firestore.rules` on 2026-08-08 — no drift.)

- [x] **Realtime Database open-rules exposure — RESOLVED 2026-08-08.** The
  Firebase email ("Realtime Database client access expires in 3 days") was NOT
  about Firestore. The project has an auto-created default RTDB instance
  (`cha-ching-c3470-default-rtdb`, asia-southeast1) that the app never uses
  (no `firebase/database` import, no `databaseURL` in config) and that held no
  data (shallow read = `null`). Its rules were test-mode
  (`.read`/`.write`: `now < 1786464000000` = open to the internet until
  2026-08-12). Locked to deny-all (`.read`/`.write`: false) via the RTDB REST
  API; verified live + confirmed unauthenticated read/write now return 401.
  Recorded in `database.rules.json` + `firebase.json` so it stays locked.
  OPTIONAL follow-up (needs Eve's OK, irreversible): delete the unused RTDB
  instance in the console to remove the product entirely.

## Deliberately deferred (decision recorded)

- **PIN hardening — declined 2026-07-29** ("Not now"). The 6-digit PIN is
  the online credential (brute-forceable against the public auth REST
  endpoint). Agreed design if revisited: PIN stays the local unlock, a
  device-stored random password does real auth, recovery phrase for new
  devices. Console mitigations above reduce (not remove) the risk.
- **CI rules role:** granting the deploy service account Rules Admin and
  dropping `continue-on-error` in `.github/workflows/deploy.yml` needs a
  console grant.

## Designed but not built

- **Spec B (2026-07-18):** per-income-source `channel` + shortfall-aware
  send plan ("send only the shortfall"). `meta.incomeChannel` is one global
  account; `fundingByChannel` nets it but is not amount-aware.

- **Statement entry doesn't update the card balance (found 2026-10-06, offered to Eve, not built).** `StatementDialog` → `setDebtCycle` only writes the cycle doc, so `creditLimit − currentBalance` (Debts "available") ignores the statement. Eve expected available credit to drop by the statement amount. Workaround: tap the balance on the Debts card to edit it inline (shipped 2026-10-06, 8a65f15); first fix set `rcbc-gold` currentBalance by hand from the bank app's available figure (₱32,641 = 50,000 − 17,359). Design question before building: the bank's "used" includes unbilled installments, so statement balance alone under-counts.

## Known rough edges (audit findings accepted as-is)

- Past months re-derive incomes from the LIVE template — editing a template
  income rewrites historical months' income/surplus. Fix needs an
  income-snapshot design (and changes how edits propagate to the current
  month).
- Unplanned rollover asymmetry: envelope/group overspend excess still
  charges its own cutoff even when closed (date-attributed unplanned rolls
  to the open one). Documented behavior in `unplannedForCutoff`.
- Category rename splits expense history (expenses store the name string);
  Quick Add's default category is the literal "Food".
- "Log payment" defaults to full balance rather than the cycle minimum.
- No push notifications for due dates (DueSoonStrip on Quick Add + This
  Month is the current mitigation).
- Screenshot import v1: English OCR model loads from CDN on first use
  (online-only first import); credits/rebates are flagged but not
  importable; no per-row category override or merchant→category memory.
- `deleteDebt` batches every payment ever logged in one batch — chunk it if
  a debt ever accumulates ~500 payment docs (decades away at current rate).
- `ToastHost.tsx` uses `fixed bottom-20` (80px), which is shorter than the
  TabBar's real height (72px content + `env(safe-area-inset-bottom)`, ~106px
  on a device with a home indicator). Its `z-[60]` means toasts render *over*
  the nav rather than vanishing, so this is cosmetic — found 2026-07-31 while
  fixing the shell's bottom reserve, deliberately left alone. If fixed, use
  the same `calc(… + env(safe-area-inset-bottom))` form AppShell now uses
  rather than another hand-tuned magic number.
- Stats can get long on a heavy month: the spending calendar lists every
  expense in the viewed month uncapped (chosen deliberately 2026-07-31 over
  a ~15-item cap and over a fixed-height scroll box).

## Open after the 2026-11-18 redesign session

UI (Palengke Price Board, commits d3e69b4..f9acff0; PRODUCT.md / DESIGN.md are the UI authority; audit in `.impeccable/audit/`):
- Stats still opens on the spending calendar; a "where it went" view would answer PRODUCT.md's first question there too.
- `ImportExpenses` is not code-split (QuickAdd imports it eagerly); main chunk ~828 KB.
- Toast dedupe drops a repeat "Marked paid" toast within 5 s (tick, undo, re-tick).
- Native checkboxes in dialogs/editors are small (their label rows are 44 px).
- Some amber banners and DESIGN.md advisory colours/sizes remain (detector advisories only).

Data (all ESTIMATE lines to re-true from statements; detail in `finances/debt-payoff-plan.md` v15y–v16f):
- Dec c2 minimum lines MariBank 850 / Landers 500 / RCBC 1,000 / EastWest 2,235.13 are ESTIMATES (Dec 15 SOAs; RCBC Dec 3). MariBank SoAs arrive in the ebyang12ebab Gmail (read-only token `briefing-google-ebyang.json`).
- New card charges after each mid-Nov statement are not yet in `statementCharges`; add them from the Dec statements (dedupe vs logged card expenses).
- Maya Black / Landers-Maya PDFs need DOB+mobile (not stored): 3 Maya Black Nov charges sit in Nov with "date unknown"; Landers Jul–Sep statements unavailable.
- Maya Easy Credit (₱3,121.55, paid) is not modelled as a debt.
- Flight home (~₱12k) not booked yet; it goes on a card, counted only in the January payoff estimate.
- January payoff (all card balances, ~₱123–126k incl. EastWest retail) decided by Eve in January.

## Open after the 2026-11-23 session

- Spending calendar + category bars follow the calendar's month arrows (22a4c83) and show
  statement lines display-only, tagged "Statement" (2e2e67b, `lib/statementSpend.ts`).
  Tapping a Statement row does nothing yet (edit lives on the card statement screens);
  a read-only detail sheet could come later if Eve asks.
- Categories added in Firestore: Education, Bank fees, Debt payment. Statement lines carry an
  optional `category` (filled by the overseer's `statement_rows`); missing -> "Card charge".

## Conventions worth knowing (see also project memory)

- Dates: ALWAYS `localIso()` (clock.ts) for stored money dates — never
  `toISOString()` (UTC shifts pre-8am PH writes a day back).
- All debt/savings balance changes ride in the same `writeBatch` as the doc
  that explains them; reversals are doc-driven (`monthKey`+`lineId` /
  `incomeId`), mirrored in restart AND restore.
- Verification: `npx tsc --noEmit && npx vitest run --no-file-parallelism
  && npx vite build` (parallel vitest hangs the Dropbox mount).
