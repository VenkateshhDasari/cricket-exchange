# Cricket Exchange — UK-Licensed Sportsbook

Full-stack cricket sportsbook scaffold. Next.js 15 App Router + Prisma + Tailwind v4 + TypeScript. Designed to be close-to-production shape for a UK Gambling Commission (UKGC) remote gambling licensee, with compliance-friendly scaffolding (GAMSTOP mirror, RG limits, self-exclusion, audit log, double-entry ledger).

**This is a demo build.** Payment integration is mocked. You cannot legally operate real-money gambling in the UK without a UKGC licence + PMLs, GAMSTOP integration, and a Medium/High funds-protection classification.

## Quick start

```bash
cd cricket-sportsbook
npm install           # one-off
npx prisma db push    # create SQLite schema
npm run db:seed       # load teams, matches, demo users
npm run dev           # http://localhost:3200
```

### Demo credentials

| Role  | Email       | Password  | Notes                         |
|-------|-------------|-----------|-------------------------------|
| User  | demo@local  | demo123   | £500 pre-funded, KYC verified |
| Admin | admin@local | admin123  | Admin panel access            |

### Scripts

```bash
npm run dev       # dev server (port 3100)
npm run build     # production build
npm run db:push   # apply schema to DB
npm run db:seed   # re-seed matches and users
npm run db:reset  # wipe + re-seed
npm run db:studio # open Prisma studio
```

## What's built

### Core money model — production-shape

- **Double-entry ledger** (`src/lib/ledger.ts`) with idempotent transfers. Every movement is two entries summing to zero per currency, or the transfer is rejected. Snapshot + reconciliation job (`reconcile()`).
- **Amounts stored as BigInt in pence.** Never float.
- **Accounts**: `user_main` / `user_bonus` / `user_locked` per user; `house_liability` / `house_revenue` / `pg_suspense` / `duty_payable` / `promo_pool` house-side.
- Bet placement locks liability (not stake) in `user_locked`; settlement moves funds accordingly for BACK and LAY.
- Reconciler at `ledger.reconcile()` — run nightly in prod.

### Bet engine (`src/lib/betEngine.ts`)

- Idempotent placement keyed by `idempotencyKey`.
- Eligibility check (age, self-exclusion, status, KYC-adjacent).
- Per-bet stake cap from user's `singleBetLimit`.
- Odds-change detection (±1% tolerance) — returns `ODDS_CHANGED` with new odds.
- Funds check against `user_main`.
- Atomic placement + ledger transfer + audit event.
- `settleMarket()` and `voidMarket()` for admin-driven resolution.

### Catalog + live feed

- Teams, matches, markets, selections in Prisma schema.
- In-memory mock odds ticker (`src/lib/oddsTicker.ts`) that jitters prices every ~2.5s and advances ball-by-ball on in-play matches.
- **SSE endpoint** at `/api/stream` pushes `odds.updated`, `match.score`, `market.suspended`, `market.open` events to the client. Match detail page subscribes and updates in real time.
- Replace ticker with SportsMonk / Betradar ingestor in production; keep SSE (or swap to WebSocket) for the push layer.

### UK compliance stubs (`src/lib/compliance.ts`)

- Age gate (18+).
- Self-exclusion registry with hashed email/phone/name+DOB keys — local mirror for GAMSTOP.
- `checkSelfExclusion()` called on registration.
- Deposit limits (daily/weekly/monthly) enforced at `mockDeposit()`.
- Per-bet limit enforced in bet engine.
- Affordability check (`affordabilityCheck()`) flags when 30-day net deposits exceed threshold (LCCP 3.4.3).
- Self-exclusion periods: 24h / 7d / 30d / 6mo / 1y / 5y.
- Audit log appends for every user/admin action worth tracking.

### Wallet (`src/lib/wallet.ts`)

- `mockDeposit()` / `mockWithdraw()` — synchronous, no real gateway.
- Withdrawal requires `kycStatus === 'VERIFIED'`.
- Transaction history via ledger entries (not a separate transactions table — single source of truth).

### User UI

- `/` — In-play + upcoming lobby with live odds summary.
- `/match/:id` — Match detail with:
  - Scorecard + live ball-by-ball strip.
  - Market tabs (Match Odds / Bookmaker / Fancy / Over runs / Fall of Wicket / Toss).
  - Back/Lay market rows with odds flashing on update, click-to-add to bet slip.
  - Bet slip with fast-stake buttons, profit/liability summary, `ODDS_CHANGED` handling.
- `/my-bets` — Open + settled tabs with full details.
- `/wallet` — Balances, transaction log, deposit/withdraw, RG links.
- `/account` — Profile, KYC status, RG limits, self-exclusion.
- `/login` + `/register` — Standard auth with 18+ age gate on register.

### Admin panel (`/admin`)

- Dashboard with live KPIs (users, stake 24h, open liability, house revenue).
- `/admin/matches` — all matches with status controls.
- `/admin/matches/:id` — per-match market list with suspend/resume, settle-by-selection, void.
- `/admin/bets` — bet stream with status filter (auto-refresh).
- `/admin/users` — user list with KYC verify and freeze/unfreeze actions.
- `/admin/audit` — append-only audit event log.

### Auth

- JWT (HS256, 8h) in `httpOnly` cookie `sb_session`.
- `bcryptjs` password hashing.
- `requireUser()` / `requireAdmin()` helpers.
- Session endpoint `/api/me` for UI.

## Architecture mapping to UKGC requirements

| UKGC requirement | Where it lives |
|---|---|
| 18+ age verification | `compliance.ts` `meetsAgeRequirement`; enforced in register API |
| Self-exclusion | `SelfExclusionRegistry` table + `recordSelfExclusion()` + `/api/account/self-exclude` |
| GAMSTOP check | `checkSelfExclusion()` at register (stub — swap for live GAMSTOP API) |
| Deposit limits | `User.dailyDepositLimit` etc. + enforcement in `mockDeposit` |
| Bet limits | `User.singleBetLimit` + enforcement in `placeBet` |
| Cool-off / self-exclusion periods | Duration selector on `/account` |
| Affordability | `affordabilityCheck()` + RG event |
| Segregated customer funds | `pg_suspense` / `house_liability` accounts — in prod these map to a segregated trust bank account |
| Audit log | `AuditEvent` table + `audit()` helper (append-only) |
| Immutable settlement trail | Ledger entries + `AuditEvent` — in prod mirror to S3 Object Lock |

## What's stubbed / not production-ready

1. **Payments** — mock only. Integrate Truelayer (open banking), Worldpay, or Adyen with MCC 7995 authorisation.
2. **KYC vendor** — no Onfido / Veriff / Jumio integration; admin manually flips `kycStatus`.
3. **GAMSTOP** — local registry only. Production needs the live API.
4. **Feed** — mock ticker. Replace with SportsMonk + Betradar.
5. **Postgres** — dev uses SQLite. Switch `datasource` to `postgresql` for prod; ledger sum-to-zero invariant should become a deferrable constraint trigger. Schema is otherwise portable.
6. **In-process state** — ticker + SSE are single-process. Behind a load balancer, swap for Redis Streams / Kafka.
7. **Bet-engine scale** — single Node process. Shard by `market_id` onto a dedicated Go service when you exceed ~500 bets/sec.
8. **Cashout** — table column exists, no endpoint. Add a cashout offer engine driven by current odds.
9. **Multi-bet slip (parlay)** — not implemented; single-bet slip only.
10. **Responsible-gaming reality-check modal** — RG events logged, modal not yet wired.
11. **TDS/UK duty accrual** — `duty_payable` account seeded; no automatic accrual on each bet. Add as a leg in `bet_place` ledger tx at 15% of GGY at settlement.
12. **Tests** — schema contract + ledger property tests live in the ARCHITECTURE spec but not yet written here. First tests to add:
    - `executeTransfer` idempotency + sum-to-zero enforcement.
    - 1k parallel `placeBet` calls on same market — assert ledger consistency.
    - `reconcile()` returns `ok: true` after any bet flow.

## Files of note

```
src/
  lib/
    auth.ts          JWT + session cookie + eligibility checks
    ledger.ts        double-entry TransferService + reconciler
    betEngine.ts     placeBet, settleMarket, voidMarket
    wallet.ts        mockDeposit / mockWithdraw / tx history
    compliance.ts    GAMSTOP mirror, self-exclusion, affordability, age gate
    oddsTicker.ts    in-memory mock feed + SSE subscribe
    audit.ts         append-only audit events
    db.ts            Prisma singleton + money formatting helpers
  app/
    (main)/          Public site (TopBar wrapper)
    admin/           Admin panel (role-gated)
    api/             REST endpoints
  components/
    MarketRow.tsx    back/lay grid with odds flash
    BetSlip.tsx      sticky bet slip with place + ODDS_CHANGED handling
    Scorecard.tsx    live score + ball-by-ball
    TopBar.tsx       public nav with balance chip
prisma/
  schema.prisma      full DB schema
  seed.ts            demo data
```

## Go-live checklist (for when you have a UKGC licence)

- [ ] Switch DB to PostgreSQL; add deferred ledger-balance constraint trigger.
- [ ] Integrate live GAMSTOP feed; automated daily re-screen.
- [ ] Integrate Onfido / Jumio for KYC; write webhook handler.
- [ ] Integrate licensed payment gateway with MCC 7995 authorisation.
- [ ] Segregated customer-funds bank account; daily reconciliation.
- [ ] SportsMonk + Betradar feeds with two-feed confirmation rule for settlement.
- [ ] Affordability light/heavy triggers; friction UX.
- [ ] Reality-check modal every 30 min in-play session.
- [ ] 15% Remote Gaming Duty accrual in every settlement ledger tx.
- [ ] LCCP evidence pack: RG tooling screenshots, self-exclusion test artefacts, fraud/AML policy docs.
- [ ] Ship audit events to S3 (Object Lock, 7-yr retention); KMS signing.
- [ ] Load test: 10k concurrent SSE + 2k bets/sec spike.
- [ ] Disaster recovery: point-in-time DB restore rehearsed; RPO < 1 min, RTO < 15 min.
