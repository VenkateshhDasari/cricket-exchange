# Cricket Exchange — Handoff Document

**Purpose:** drop this into a fresh Claude Code session on your personal laptop and the agent has complete context. You can tell it: *"read HANDOFF.md and continue from the Pending section."*

Last updated: 2026-04-23. Project location on this laptop: `/Users/venkateshdasari/Desktop/cricket-exchange/cricket-sportsbook`. You said you're pushing to personal GitHub — clone that repo on the new laptop and start from step 1 of **Bootstrap** below.

---

## What this is

A coin-mode (play-money) cricket betting exchange, UI patterned on tiger365.pro's client, built on a production-shape backend. Goal: prove the end-to-end loop works with coins first, then wire real cricket data + real payments for a regulated jurisdiction (user is UK-based; UKGC licensing is the long-term path).

**Current state: coin-mode demo, end-to-end functional.** A user registers, an admin credits coins, the user places back/lay bets on live simulated matches, sees per-outcome P/L update as they change the slip, cashes out early if the market moves in their favour, watches settlement happen automatically, sees everything in their history. Admin has a per-user timeline with transactions, bets, RG events, and audit log.

**Not a production system.** SQLite, no real payment gateway, no real cricket API, no rate limits, no KYC vendor integration. Architecture designed to swap those in — see **Production path** below.

---

## Bootstrap on a new laptop

```bash
# 1. clone from your personal GitHub
git clone <your repo url> cricket-sportsbook
cd cricket-sportsbook

# 2. install
npm install        # ~345 packages, ~30s

# 3. create dev DB + seed data
cp .env.example .env       # uses SQLite file:./dev.db
npx prisma db push         # creates all tables
npm run db:seed            # 9 matches (3 live), admin + demo user

# 4. run
npm run dev                # localhost:3200
```

Log in as one of:
- **Admin:** `admin@local` / `admin123` — has access to `/admin`
- **Demo:** `demo@local` / `demo123` — pre-granted 500 coins, KYC verified

```bash
# 5. verify nothing broke in transit
npm run test:break         # runs tests/break.ts — should be 12/12 🟢
```

If anything fails, don't proceed. The break tests are the canary. Most likely cause on a fresh machine is a Prisma generate step missed — `npx prisma generate && npm run dev`.

---

## What works end-to-end (verified)

These have all been exercised via the break tests, curl, or browser and are currently correct:

1. **Auth**: JWT in httpOnly cookie, 8-hour session, logout clears.
2. **Registration**: age 18+ gate, self-exclusion check against local registry, user accounts (`user_main`, `user_locked`, `user_bonus`) auto-provisioned.
3. **Admin coin grants**: positive/negative amounts, reason field, correct ledger tx type (`admin_grant`), appears immediately in user history and top-strip balance.
4. **Bet placement** (atomic):
   - BACK and LAY both, correct liability math.
   - Idempotency: duplicate `(userId, idempotencyKey)` returns same bet (doesn't double-place).
   - In-transaction re-validation of odds (±1% tolerance), market status, funds.
   - Failed placements never leave orphan bet rows — entire flow is one `$transaction`.
5. **Live match progression**: every 2.5s a ball is bowled, runs/wickets/overs advance, ball-by-ball strip updates.
6. **State-driven odds**: `oddsModel.ts` computes implied win probability from runs/wickets/overs/format, converts to decimal back/lay with spread.
7. **Market suspension on wicket**: bookmaker + match_odds auto-suspend for 2.5s, others stay live.
8. **Settlement**:
   - Admin manually settles any market by selecting the winning outcome.
   - BACK and LAY bets settled correctly (refund + profit credited, or liability forfeited).
   - Double-settlement rejected.
   - Market void refunds all open bets.
9. **Cashout**: live offer polls every 3s, correct `lockedProfit = K*(Oorig-Onow)/Onow` math for BACK (mirrored for LAY), atomic execution, bet transitions to `CASHED_OUT`.
10. **Position/book display**: per-outcome P/L shows next to each selection. When slip stake changes, projected position displays as `current → projected` with yellow highlight.
11. **Admin panel**: dashboard KPIs, matches list with status controls, per-market settle/void/suspend, bet stream with status filter, user list with KYC verify + freeze + grant coins, per-user history page with 4 tabs (txns/bets/RG/audit), audit log.
12. **Match auto-restart**: when a match completes, `instrumentation.ts`'s ticker detects it and resurrects the oldest completed match back to `0/0 (0.0)` so the demo is always live.
13. **Transaction history grouping**: bet settlements that produce multiple ledger legs (liability refund + profit) display as one row in the user's wallet view.

---

## Known gaps / rough edges

Not dealbreakers, but you should know:

### Behavioural
- **Resurrection reuses the same teams.** When a live match finishes, the ticker resets IT back to 0/0. A new fixture isn't scheduled. Better long-term: spawn new matches from a pool on resurrect.
- **Session P/L not in top strip.** Current top strip shows balance + exposure. Design brief (§6 anti-patterns) argued for running P/L to fight continuation-drift; not yet implemented.
- **Reality-check modal not wired.** `rgEvents` table exists, nothing fires the 30-min interrupt.
- **Dark mode toggle in sidebar ("MODE: LIGHT") is decorative.** Click does nothing.
- **TV pill on match detail is decorative.** No stream integration.

### Technical
- **SQLite single-writer ceiling.** Break tests cap concurrent bets at 10 (S1) + 50 sequential (S1b). Postgres would handle 100+ concurrent. The break tests prove correctness at 10 concurrent; throughput above that requires Postgres.
- **Dev server occasionally exits on idle** (the Bash background-task mechanism on this laptop seems to clean up idle processes). Just `npm run dev` to restart. Your own GitHub-cloned setup might not have this problem.
- **No rate limiting** on `/api/bets`. A malicious client could spam the endpoint. `@upstash/ratelimit` + Redis or a simple in-memory map per IP is the obvious add.
- **Client-side idempotency key** is generated per-click (`bet_${Date.now()}_${random}`). If a user double-clicks extremely fast, two different keys get sent. The server accepts both as separate bets. Fix: generate one key when the slip is populated, reuse until slip clears.
- **No cashout scenario in break.ts.** Cashout was verified by curl E2E (I saw BACK 50 @ 1.67 cash out at 62.31 with +12.31 locked profit on a real price shift). Adding S12 to break.ts is a 30-line paste from this doc's planned test at the end.
- **Prisma `$transaction` timeouts** bumped to 20s / maxWait 30s in `placeBet`, `executeTransfer`, `acceptCashout`. Default 5s is too aggressive under load.
- **`audit()` must not be called inside an open `$transaction`** — it uses the top-level client and deadlocks on the write lock. Always call audit after `$transaction` returns. This bit us in cashout; pattern is now "return auditMeta from tx, call audit outside".
- **SSE stream (`/api/stream`)** is single-process and in-memory. Behind a load balancer this breaks — needs Redis Streams or NATS JetStream in production.

### Visual / UX
- **No skeleton loaders.** Pages show blank card until data arrives.
- **No count-up/down balance animation.** Top-strip balance snaps to new value. Design brief flagged this.
- **Bet slip transitions** are instant. A slide-in animation on populate, slide-out on clear, would make it feel weighted.
- **Odds flash is 320ms** — feels right for single updates; under the current simulator's cadence of one update per match per 2.5s it's perfect, but under denser real feeds we'd want batching (max 2 flashes/cell/sec).
- **Mobile layout not tested.** Everything is built desktop-first; a real exchange audience is 70% mobile. The TopBar/Sidebar grid at 190+1fr breaks below ~900px.
- **No positions on fancy markets.** Position/book display works on every market the user has bet on, but the preview-on-slip-hover only renders nicely for 2-selection markets (match odds, bookmaker). Multi-selection markets (e.g. top batsman) aren't supported by the current `PositionBadge` render.

### Integration placeholders
- **No real cricket API.** `cricketSim.ts` is a plausible simulator, not a feed. `oddsTicker.ts` has a clear swap-point: replace `advanceOneBall(state)` with a call to a real provider. See **Real data path** below.
- **No real payment gateway.** Mock deposit/withdraw endpoints exist in `src/lib/wallet.ts` but user UI no longer calls them (coin-mode only).
- **No KYC vendor.** Admin manually flips `kycStatus` to VERIFIED.
- **GAMSTOP integration stubbed.** Local `SelfExclusionRegistry` table mirrors the shape, no live feed.

### Compliance not implemented
- `gst_payable` / `duty_payable` accounts exist but no accrual logic.
- RG limits enforced on deposit (irrelevant in coin mode), not on bet placement (except per-bet max).
- 30-min reality check inactive.
- Audit log stored in SQLite, not shipped to S3 Object Lock.

---

## Architecture at a glance

```
Next.js 15 App Router + TypeScript + Tailwind v4
Prisma + SQLite (dev) / Postgres (production, planned)
JWT via jose, httpOnly cookie sb_session (8h)
SSE for live odds push (upgrade to WebSocket + Redis Streams for scale)
instrumentation.ts boots the odds ticker on server start
```

### Directory layout

```
cricket-sportsbook/
├── prisma/
│   ├── schema.prisma              # single source of truth for DB
│   └── seed.ts                    # 9 matches, admin + demo user
├── src/
│   ├── lib/                       # pure-TS backend modules
│   │   ├── db.ts                  # Prisma singleton + SQLite pragma + BigInt helpers
│   │   ├── auth.ts                # JWT sign/verify + session + eligibility
│   │   ├── ledger.ts              # executeTransfer + ensureHouseAccounts + reconcile
│   │   ├── betEngine.ts           # placeBet + settleMarket + voidMarket (atomic)
│   │   ├── cashout.ts             # computeOffer + acceptCashout
│   │   ├── position.ts            # per-outcome P/L math + projectPosition (hover preview)
│   │   ├── oddsModel.ts           # implied win probability from match state
│   │   ├── cricketSim.ts          # ball-by-ball simulator
│   │   ├── oddsTicker.ts          # the live engine (drives all markets)
│   │   ├── compliance.ts          # age gate, self-exclusion, affordability
│   │   ├── audit.ts               # append-only audit log writer
│   │   └── wallet.ts              # mock deposit/withdraw (unused in coin mode)
│   ├── components/                # all CLIENT components
│   │   ├── AppShell.tsx           # main public-area shell
│   │   ├── Sidebar.tsx            # dark-brown left nav
│   │   ├── TopStrip.tsx           # balance + exposure + welcome
│   │   ├── LobbyClient.tsx        # home page lobby (live/today/later)
│   │   ├── MatchDetailClient.tsx  # match page (markets + right pane + cashout row)
│   │   ├── MarketRow.tsx          # 6-cell back/lay grid with PositionBadge
│   │   ├── OddsCell.tsx           # single cell with flash animation
│   │   ├── BetSlip.tsx            # compact slip (side-tinted border)
│   │   └── Scorecard.tsx          # live score + ball-by-ball pills
│   ├── store/
│   │   └── betSlip.ts             # Zustand store — 1 active slip entry
│   ├── app/
│   │   ├── globals.css            # design tokens + all component styles
│   │   ├── layout.tsx             # root layout + Google Fonts
│   │   ├── (main)/                # public shell (wraps in AppShell)
│   │   │   ├── layout.tsx
│   │   │   ├── page.tsx           # home → LobbyClient
│   │   │   ├── upcoming/
│   │   │   ├── match/[id]/        # → MatchDetailClient
│   │   │   ├── my-bets/
│   │   │   ├── wallet/
│   │   │   ├── account/
│   │   │   ├── login/
│   │   │   └── register/
│   │   ├── admin/                 # role-gated, separate shell
│   │   │   ├── layout.tsx
│   │   │   ├── page.tsx           # dashboard with live KPIs
│   │   │   ├── matches/[id]/      # per-match market controls
│   │   │   ├── bets/              # live bet stream
│   │   │   ├── users/[id]/        # per-user history (4 tabs)
│   │   │   └── audit/
│   │   └── api/
│   │       ├── auth/{register,login,logout}/
│   │       ├── me/                 # current session + balance
│   │       ├── matches/[id]/{route,position}/
│   │       ├── bets/              # GET list, POST place
│   │       ├── bets/[id]/cashout/  # GET offer, POST accept
│   │       ├── wallet/            # balance + transactions
│   │       ├── account/{limits,self-exclude}/
│   │       ├── stream/            # SSE — odds + score events
│   │       └── admin/...          # all admin mutations
├── tests/
│   └── break.ts                   # 12-scenario adversarial runner
├── instrumentation.ts             # Next.js hook → startTicker() on boot
├── next.config.js
├── package.json                   # scripts: dev, build, db:seed, db:reset, test:break
├── tsconfig.json                  # @/* → src/*
└── HANDOFF.md                     # this file
```

### Data model highlights

```
User ─┬── Account (user_main / user_bonus / user_locked)
      ├── Bet (idempotencyKey unique per user, placeTxId, settleTxId)
      ├── Session (tokenHash)
      ├── KycDocument
      └── RgEvent

Account ─── LedgerEntry (the source of truth for balances)
                │
LedgerTransaction ──┴── idempotencyKey unique globally
                        txType: admin_grant | bet_place | bet_settle_win/loss |
                                bet_cashout | refund | adjust_manual …

Match ─── Market ─── Selection
  │                       │
  └── in-play state       └── Bet (via selectionId)

AuditEvent — append-only, NEVER updated
SelfExclusionRegistry — hashed email/phone/name+DOB → shared across tenants
```

All money stored as `BigInt` **minor units** (pence / coin-cents). Never float. The Currency column says `"GBP"` for every account but the UI labels amounts as "coins" (swap at presentation layer when going real-money — no schema migration needed).

### Key invariants (enforced by break tests)

1. **Every ledger transaction sums to zero** per currency. `executeTransfer` checks before touching the DB.
2. **User accounts never go negative.** `house_liability` + `duty_payable` are the only accounts allowed to be negative (they represent what the house owes users).
3. **Bet atomicity.** `bet.create` and its ledger transfer are in one Prisma `$transaction`. No possibility of an ACCEPTED bet without a corresponding `bet_place` ledger entry.
4. **Idempotency everywhere.** Every money-moving operation takes an `idempotencyKey`. Duplicate keys return the prior result. Unique constraints back this up at DB level.
5. **Reconciliation.** `ledger.reconcile()` sums all entries per account and asserts equals the snapshot. Break tests call it after every scenario.

---

## The simulator & odds model

`oddsTicker.ts` ticks every 2.5s. For each IN_PLAY match:

1. Pulls cached `MatchState` (loaded once per match; invalidated on resurrect).
2. `advanceOneBall(state)` → returns `{ next, event }` — event is one of `dot|one|two|three|four|six|wicket|wide|noball`. Wides and no-balls add runs without incrementing the over; all others do.
3. Persists new score + ball-by-ball strip to DB.
4. `refreshMatchOdds(matchId, next)` recomputes for every open market:
   - **match_odds / bookmaker**: uses `winnerMarketOdds(state)` — implied probability from required run rate (chasing) or projected final score vs par (first innings).
   - **session_runs**: `sessionRunsOdds(state, startOver, endOver)` — line is half-value around expected total; odds flat ~50/50 with 3% spread.
5. If the event was a wicket, suspends `bookmaker` + `match_odds` for 2.5s.
6. If `currentWickets >= 10` or `currentOver >= formatOvers(format)`, flips `status → COMPLETED`. The ticker's next iteration will then resurrect an older completed match.

To **swap in a real feed**, replace step 2 with a poll of your provider's API (CricAPI, Cricbuzz unofficial, SportsDB — see **Real data path** below). The rest stays identical; `oddsModel.ts` only needs `MatchState`, which you can construct from any feed.

---

## Pending — prioritised

If I were picking up tomorrow, this is the order I'd tackle them. Top of list is highest leverage for "feels like a real exchange."

### High impact
1. **Real cricket data feed** (fixtures + live scores). The sim is good but real team names / real matches / real scores is what makes a demo believable. Stick with the derived-odds model for a coin-mode product — even in production you derive odds from true match state, you don't outsource the market-making.
2. **Session P/L in top strip** (from design brief §6). Critical for user welfare and differentiates us from tiger.
3. **Rate limit on `/api/bets`**. Trivial to add with a per-user sliding window — protects the engine.
4. **Mobile layout.** `.app-shell` grid breaks below 900px. Either collapse the sidebar to a bottom bar or slide-out drawer.
5. **Live odds fan-out via Redis pub/sub** when you deploy behind more than one process. Single-process SSE works for development and single-dyno deployments only.

### Medium impact
6. **Cashout test in break.ts** (S12). Template is in the earlier S1–S11 style; exercises: place BACK, shift odds, accept cashout, assert correct profit + status.
7. **Spawn new matches on resurrect** instead of resetting the same fixture.
8. **Count-up / down balance animation** (30 lines of code — interpolate with requestAnimationFrame).
9. **Skeleton loaders** on match detail (markets card outline before data arrives).
10. **Reality check interrupt** (30-min modal with session stats — RG-critical, table + logic exists).

### Production prep (parallel track)
11. **Postgres migration.** Change `datasource provider` in schema, update `DATABASE_URL`, `prisma db push`. Add a **deferrable constraint trigger** enforcing ledger_tx sum-to-zero at the DB level (SQLite can't do this; we check in code). Prisma generates TypeScript types from schema so app code doesn't change.
12. **Dedicated Go bet engine** sharded by `market_id` when you pass ~500 bets/sec. The Prisma + Node path is fine up to that. Refactor point is the `placeBet` function; the HTTP route stays identical.
13. **KYC vendor**: Onfido / Veriff / Signzy. Add a webhook handler that flips `user.kycStatus` and fires an RgEvent.
14. **Real payment gateway**: Truelayer (open banking) for UK, Adyen for international. Maps onto the existing `pg_suspense` account — `mockDeposit` gets replaced with a PG-webhook-driven flow.
15. **GAMSTOP live API** + daily re-screen. The `SelfExclusionRegistry` table is already shaped for this.
16. **S3 Object Lock** for audit stream. Ship `AuditEvent` rows to an append-only bucket with Compliance mode, 7-year retention, KMS-signed. UKGC will ask for this.

### Bigger features
17. **Multi-bet slip (parlay)**.
18. **Player markets** (top batsman, top bowler, man of the match). Requires a `Player` model and a feed that reports per-player stats.
19. **Trader workstation** at `/admin/trading` — keyboard-heavy dense UI, kill-switches, price-override audit trail. The admin panel works but isn't "trader grade."
20. **Live video / low-latency stream**. Tied to rights deals — probably won't happen for a coin-mode demo.

---

## Conventions you should respect

Things I learned the hard way; keeping these prevents rework:

- **Currency is stored as `BigInt` in minor units, always.** Do not introduce `number` for amounts anywhere in the data path.
- **Tailwind v4 — no `tailwind.config`.** Everything lives in `src/app/globals.css`. Custom tokens use CSS variables (`var(--accent)`, `var(--back-1)`, etc.). Don't import `slate-*` / `blue-*` etc. — use the variables.
- **Icons: `lucide-react` only.** Never `react-icons` or inline SVG.
- **No client components in `(main)/` route group.** Next.js 15 RSC bundler has a known bug. Keep client components in `src/components/`.
- **Tables.** Scroll wrappers always use `w-full overflow-x-auto` + `minWidth: max-content`. Never `table-fixed` or `colgroup` percentages. Wide tables scroll; they do NOT compress on mobile.
- **Idempotency keys are mandatory** on any money-moving route. Generate client-side, attach to every request. Server returns the same result for the same key.
- **Never call `audit()` inside an open `$transaction`** — it uses the top-level Prisma client and deadlocks. Return audit metadata from the tx, call `audit()` after the tx returns.
- **`$transaction` options** for any money-moving transaction: `{ maxWait: 30_000, timeout: 20_000 }`. Prisma's 5s default is too aggressive.
- **Back cells cyan, lay cells pink — always.** UK/India exchange convention. Users' muscle memory is calibrated. Never swap.
- **Break tests are the canary.** Run `npm run test:break` before committing anything that touches `ledger.ts` / `betEngine.ts` / `cashout.ts`.

---

## Gotchas specific to this codebase

**If you see:** *"Could not find the module ... in the React Client Manifest"*
→ Known Next.js 15 bug when client components live inside a `(route-group)/`. Move the file to `src/components/` and import from there.

**If you see:** *"Operations timed out after N/A"*
→ Either SQLite under concurrent-write pressure (dev), or Prisma `$transaction` timeout (under 5s default). Solutions: reduce concurrency, bump `{ maxWait, timeout }`, move to Postgres.

**If you see:** *"Transaction already closed: A commit cannot be executed on an expired transaction"*
→ You have an `await` inside `$transaction` that takes longer than `timeout`. Usually means an `audit()` call inside the block (it uses the top-level client and deadlocks). Refactor per convention above.

**If you see:** *"Unique constraint failed on (userId, idempotencyKey)"*
→ Two requests raced with the same key. The retry is fine (engine returns the winning bet). The `placeBet` function handles `P2002` already.

**If the odds look absurd** (back 15.0, lay 2.0, etc.) after a long dev session
→ Stale values from an earlier simulator run. `npm run db:reset` — clean state.

**If the dev server keeps dying on idle**
→ Local Bash-task cleanup quirk on this laptop. On your personal machine it shouldn't happen. If it does, just `npm run dev` again.

**If `prisma db push` says "The database is already in sync" but queries error with "table does not exist"**
→ Dev server has an open Prisma client holding old schema via WAL. Stop dev, delete `prisma/dev.db*` (all three files), `prisma db push`, `npm run db:seed`, `npm run dev`.

---

## Real data path (when you're ready)

Rough sketch, no code written yet:

```ts
// src/lib/feed/provider.ts
export interface FeedProvider {
  listLiveMatches(): Promise<RawMatch[]>;
  pollMatch(matchId: string): Promise<RawMatchState>;
}

// src/lib/feed/cricketdata.ts  (free tier: cricketdata.org, needs API key)
export class CricketDataProvider implements FeedProvider { /* fetch + parse */ }

// src/lib/feed/synthetic.ts  (current behaviour)
export class SyntheticProvider implements FeedProvider { /* uses cricketSim */ }

// oddsTicker.ts picks provider based on env.CRICKET_API_KEY
const provider = process.env.CRICKET_API_KEY
  ? new CricketDataProvider(process.env.CRICKET_API_KEY)
  : new SyntheticProvider();
```

Providers to consider (all have free tiers, ~100 req/day — enough for polling 5 live matches every 30s):
- **cricketdata.org** — clean API, requires email signup for key
- **cricapi.com** — similar
- **Cricbuzz unofficial** — no key but terms-of-service risk
- **SportsDB** — free, requires no key, lower data quality

The odds model (`oddsModel.ts`) is provider-agnostic. Plug in real state, odds come out real.

---

## Demo credentials reference

```
Admin:  admin@local  / admin123    (role ADMIN, can grant coins to anyone)
Demo :  demo@local  / demo123      (role USER,  500 coins pre-granted, KYC VERIFIED)
```

To reset everything and start fresh:
```bash
npm run db:reset                 # wipes + re-seeds
```

---

## Scripts summary

```json
{
  "dev":         "next dev -p 3200",             // local dev (:3200)
  "build":       "prisma generate && next build",// prod build
  "start":       "next start -p 4500",           // prod server
  "lint":        "next lint",
  "db:push":     "prisma db push",               // apply schema
  "db:seed":     "tsx prisma/seed.ts",           // load fixtures
  "db:studio":   "prisma studio",                // DB browser
  "db:reset":    "prisma db push --force-reset && npm run db:seed",
  "test:break":  "... break tests ..."           // ADVERSARIAL suite — 12/12 🟢
}
```

---

## Final status (honest version)

- **Does every claimed feature work?** Yes, for the core flow (register → admin-grant → bet → live match progression → position updates → cashout or settle → history). I tested each of those with curl and the 12 break scenarios.
- **Is it bug-free?** No system is. The **known** bugs are listed in "Gotchas" and "Rough edges". The unknown ones are unknown — that's why the break tests exist and should grow.
- **Is it production-ready?** No. Needs everything in the "Production prep" list. But the **shape** is right: double-entry ledger, atomic placement, idempotency, invariants — you can swap SQLite for Postgres, synthetic for real feed, mocks for real payments, and the app code barely changes.
- **Is it tiger365-feeling?** Much closer than it was 48 hours ago. 9-match lobby, dense rows, live state-driven odds, auto-suspension, position preview, cashout, match auto-restart. What's still missing versus tiger: real data volume (100s of matches), video stream, mobile optimization, player markets.

Good place to pause. Pick up at the **Pending** list.
