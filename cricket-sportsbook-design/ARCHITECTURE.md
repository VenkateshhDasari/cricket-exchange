# Cricket Sportsbook — Production Architecture

**Status:** design spec, v0.1
**Assumptions:** operator is properly licensed (Sikkim/Nagaland intrastate, OR Curaçao/MGA offshore, OR B2B white-label). Payment rails and geo-gating follow the license — do **not** proceed to build until this is nailed down.

---

## 0. Executive summary

A cricket-first sportsbook with exchange-style depth in the in-play market, built on a micro-services core with a **double-entry ledger wallet** as the system of record for all money. Live data feed is SportsMonk for scores/stats, with a second feed (Betradar or Sportradar Live Odds Service) for odds and liquidity reconciliation — **never trust a single feed for settlement**. Bet placement is a sharded, idempotent, in-memory engine fronted by WebSockets; settlement is event-sourced from the feeds with a human-override admin path. Deployment is AWS, multi-AZ, with Redis Streams / Kafka between services. Target: 10k concurrent, ~2k bets/sec peak, sub-200ms bet-placement acknowledgement.

---

## 1. System architecture

### 1.1 Logical view (services)

```
┌─────────────────────────────────────────────────────────────────────┐
│                              EDGE                                    │
│   CloudFront (CDN) ── ALB ── WAF ── Bot-protection (Cloudflare)     │
└──────────────────────┬──────────────────────────┬───────────────────┘
                       │                          │
                 ┌─────▼──────┐           ┌───────▼────────┐
                 │  Web / App │           │  Socket Gateway │
                 │ (Next.js)  │           │  (Node/uWS)     │
                 └─────┬──────┘           └───────┬────────┘
                       │                          │
┌──────────────────────▼──────────────────────────▼────────────────────┐
│                         API GATEWAY (Kong/APISIX)                    │
│           JWT verify · rate-limit · IDOR checks · audit-log          │
└─┬───────┬───────┬──────┬─────────┬─────────┬─────────┬─────────┬────┘
  │       │       │      │         │         │         │         │
  ▼       ▼       ▼      ▼         ▼         ▼         ▼         ▼
┌────┐ ┌────┐ ┌────┐ ┌─────┐ ┌───────┐ ┌────────┐ ┌──────┐ ┌────────┐
│User│ │KYC │ │Wall│ │ Bet │ │ Odds  │ │Settlem.│ │Payout│ │ Fraud  │
│Svc │ │Svc │ │et  │ │Engine│ │Engine │ │ Engine │ │ Svc  │ │Engine  │
└─┬──┘ └─┬──┘ └─┬──┘ └──┬──┘ └───┬───┘ └────┬───┘ └──┬───┘ └────┬───┘
  │      │      │       │        │          │        │          │
  └──────┴──────┴───────┴────────┴──────────┴────────┴──────────┘
                              │
         ┌────────────────────┼────────────────────┐
         ▼                    ▼                    ▼
   ┌──────────┐          ┌──────────┐       ┌────────────┐
   │PostgreSQL│          │  Redis   │       │   Kafka    │
   │ (primary │          │(cache +  │       │ (event bus │
   │  ledger) │          │ Streams) │       │  / audit)  │
   └──────────┘          └──────────┘       └────────────┘

                ┌─────────────────────────────────────┐
                │   External feeds (redundant pair)    │
                │   SportsMonk  +  Betradar/Sportradar │
                │   Ingestor → Odds Engine → Bet Engine │
                └─────────────────────────────────────┘
```

### 1.2 Key design decisions

- **Wallet is a separate service with its own DB.** No other service writes to the ledger. All money moves through a single `TransferService` with two-phase idempotent semantics.
- **Bet Engine is in-memory, sharded by market_id.** A bet is matched and validated in RAM, then persisted via outbox → Kafka → ledger consumer. Never do a synchronous DB write in the hot path.
- **Settlement is event-sourced.** Every feed event lands in Kafka (`topic: feed.cricket.v1`). Settlement consumer computes outcomes → writes settlement records → emits `bet.settled` → wallet consumer credits winnings. Replayable from offset.
- **Odds are pushed, not polled.** One WebSocket per user; fan-out over Redis Streams or NATS JetStream. Clients subscribe to markets, not matches, to cut traffic ~80%.

### 1.3 Cricket market structure (what tiger365 / betfair / bet365 all implement)

You need all of these day-one for a cricket product that doesn't feel weaker than incumbents:

| Market | Notes |
|---|---|
| Match Odds | Home / Away / Draw (Tests only). Back/lay with exchange depth. |
| Bookmaker Odds | Fixed-odds wrapper over match odds. |
| Session / Fancy | Runs in next N overs (6/10/15/20). **Highest bet volume in SA market.** |
| Lambi (long) | Total innings runs. |
| Wicket method | Caught / Bowled / LBW / Run-out. |
| Over-by-over | Runs in this over, 6 in over, wicket in over. |
| Player markets | Top batsman, top bowler, man of the match, 50/100 scored. |
| Toss | Coin-flip outcome. |
| Fall-of-wicket | Next wicket between balls X and Y. |

Session/fancy is what makes the Indian/SA cricket market different from a vanilla sportsbook — it needs **ball-by-ball event settlement**, not match-level. This is the hardest part. Budget for it explicitly.

---

## 2. Tech stack and justification

| Layer | Choice | Why |
|---|---|---|
| Web/App | **Next.js 15 (App Router) + React Native** | You already know Next; RN shares business logic. Edge runtime for odds-marketing pages. |
| API services | **Go (bet/odds/settlement) + Node.js (user/admin/CMS)** | Go for the hot path — predictable GC, cheap concurrency, sub-ms latency. Node for CRUD surfaces. **Node alone will not hit your latency/throughput targets on bet engine.** |
| Real-time | **uWebSockets.js** gateway + **Redis Streams** for fan-out | Tested at 100k+ concurrent on a single node. Socket.io is too heavy. |
| Primary DB | **PostgreSQL 16** | ACID, `SERIALIZABLE` isolation, logical replication, strong tooling. **Not MySQL** — you need deferred constraints and proper `FOR UPDATE SKIP LOCKED` for the bet queue. |
| Cache | **Redis 7** (cluster mode) | Sessions, odds snapshots, rate-limiting (sliding window), distributed locks for match-settlement. |
| Event bus | **Kafka (MSK)** | Audit log that is also the settlement source of truth. Retain forever on feed topic. |
| Time-series | **TimescaleDB** (Postgres extension) | Bet-volume, odds-history, P&L curves — all time-series. Keeps stack smaller than adding Influx. |
| Search / analytics | **ClickHouse** | For admin dashboards, trader tools, fraud pattern queries. Postgres is too slow at 10M+ bets. |
| API gateway | **Kong** or **APISIX** | JWT, rate limits, mTLS to services, plugin ecosystem. |
| Infra-as-code | **Terraform + Helm** | Standard. |
| CI/CD | **GitHub Actions → ArgoCD → EKS** | GitOps; every deploy auditable. |
| Observability | **OpenTelemetry → Grafana + Loki + Tempo + Prometheus** | Self-hosted, cheap, and required for regulator audit trails. |
| Feature flags | **Unleash** (self-hosted) | You'll disable markets, kill-switch bet types, A/B odds margins. Must not be SaaS for compliance. |

### Where your current Pulse stack does NOT fit

- MySQL → **switch to Postgres** for the sportsbook. You want advisory locks, range types (for settlement windows), `jsonb` with GIN, partial indexes. Keep MySQL if you want, but ledger goes to Postgres.
- Socket.io → keep for admin panel. Replace with uWS for user-facing odds.
- Pure Next.js API routes → fine for admin/user-CRUD, wrong for bet engine. Bet engine goes to a dedicated Go service.
- No Redux → keep that discipline. For bet slip, use Zustand or Jotai (small, testable, no Redux bloat).

---

## 3. Database schema — wallet, bets, transactions

### 3.1 Double-entry ledger (the non-negotiable core)

Every movement of money is **two rows**: a debit from one account and a credit to another. Balance is derived (`SUM(amount)` over `account_id`, or materialized for perf). There is **no** `balance` column on the user. Ever.

```sql
-- every fund holder is an "account" — users, house, bonus pool, payment-gateway suspense, operator revenue
CREATE TABLE accounts (
  id              BIGSERIAL PRIMARY KEY,
  account_type    TEXT NOT NULL CHECK (account_type IN
                    ('user_main','user_bonus','user_locked','house_liability',
                     'house_revenue','pg_suspense','fee','promo_pool')),
  owner_user_id   BIGINT REFERENCES users(id),      -- null for house accounts
  currency        CHAR(3) NOT NULL,
  created_at      TIMESTAMPTZ DEFAULT now(),
  closed_at       TIMESTAMPTZ,
  UNIQUE (owner_user_id, account_type, currency)
);

-- one entry per transaction, grouping the legs
CREATE TABLE ledger_transactions (
  id                BIGSERIAL PRIMARY KEY,
  tx_type           TEXT NOT NULL,   -- 'deposit','withdrawal','bet_place','bet_settle','refund','bonus_grant','bonus_convert','adjust_manual'
  idempotency_key   TEXT NOT NULL UNIQUE,
  reference_type    TEXT,            -- 'bet','payment','admin_adjustment'
  reference_id      BIGINT,
  created_at        TIMESTAMPTZ DEFAULT now(),
  created_by        TEXT             -- user id, service name, or admin id
);

-- the double-entry legs; sum per tx must be zero per currency
CREATE TABLE ledger_entries (
  id                BIGSERIAL PRIMARY KEY,
  tx_id             BIGINT NOT NULL REFERENCES ledger_transactions(id),
  account_id        BIGINT NOT NULL REFERENCES accounts(id),
  amount_minor      BIGINT NOT NULL,    -- signed; store minor units (paise/cents). NEVER float.
  currency          CHAR(3) NOT NULL,
  created_at        TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX ON ledger_entries (account_id, created_at DESC);
CREATE INDEX ON ledger_entries (tx_id);

-- enforce the "sum to zero" invariant at the DB level
CREATE OR REPLACE FUNCTION ledger_tx_must_balance() RETURNS TRIGGER AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM ledger_entries WHERE tx_id = NEW.tx_id
    GROUP BY currency HAVING SUM(amount_minor) <> 0
  ) THEN
    RAISE EXCEPTION 'ledger imbalance on tx_id=%', NEW.tx_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- fire at end of statement, deferrable
CREATE CONSTRAINT TRIGGER ledger_balance_check
  AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION ledger_tx_must_balance();
```

**Balance read path** uses a materialized snapshot for performance:

```sql
CREATE TABLE account_balance_snapshot (
  account_id       BIGINT PRIMARY KEY REFERENCES accounts(id),
  balance_minor    BIGINT NOT NULL,
  last_entry_id    BIGINT NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL
);
```
Updated in the same tx as the ledger insert. Reconciler job every N minutes re-sums `ledger_entries` and asserts equality; discrepancies page on-call.

### 3.2 Bets

```sql
CREATE TABLE matches (
  id              BIGSERIAL PRIMARY KEY,
  sportsmonk_id   BIGINT UNIQUE,     -- external correlation
  sport           TEXT NOT NULL,     -- 'cricket'
  format          TEXT NOT NULL,     -- 'T20','ODI','Test','T10'
  home_team_id    BIGINT NOT NULL,
  away_team_id    BIGINT NOT NULL,
  starts_at       TIMESTAMPTZ NOT NULL,
  status          TEXT NOT NULL,     -- 'scheduled','in_play','completed','abandoned','void'
  metadata        JSONB NOT NULL DEFAULT '{}'
);

CREATE TABLE markets (
  id              BIGSERIAL PRIMARY KEY,
  match_id        BIGINT NOT NULL REFERENCES matches(id),
  market_type     TEXT NOT NULL,     -- 'match_odds','session_6_overs','wicket_method',...
  parameters      JSONB NOT NULL,    -- {"over_start":0,"over_end":6,"team":"home"}
  status          TEXT NOT NULL,     -- 'open','suspended','closed','settled','voided'
  opened_at       TIMESTAMPTZ NOT NULL,
  closed_at       TIMESTAMPTZ,
  settled_at      TIMESTAMPTZ,
  winning_outcome JSONB,
  UNIQUE (match_id, market_type, parameters)
);

CREATE TABLE selections (
  id              BIGSERIAL PRIMARY KEY,
  market_id       BIGINT NOT NULL REFERENCES markets(id),
  name            TEXT NOT NULL,     -- 'home','away','draw','over_39.5','yes'
  current_back    NUMERIC(10,4),     -- displayed decimal odds
  current_lay     NUMERIC(10,4),
  status          TEXT NOT NULL
);

CREATE TABLE bets (
  id              BIGSERIAL PRIMARY KEY,
  user_id         BIGINT NOT NULL REFERENCES users(id),
  market_id       BIGINT NOT NULL REFERENCES markets(id),
  selection_id    BIGINT NOT NULL REFERENCES selections(id),
  side            TEXT NOT NULL CHECK (side IN ('back','lay')),
  stake_minor     BIGINT NOT NULL,
  odds_decimal    NUMERIC(10,4) NOT NULL,
  potential_return_minor BIGINT NOT NULL, -- computed: stake * odds
  liability_minor BIGINT NOT NULL,        -- what the user can LOSE (= stake for back, = (odds-1)*stake for lay)
  status          TEXT NOT NULL CHECK (status IN
                    ('pending','accepted','rejected','matched','unmatched','settled_won','settled_lost','voided','cashed_out')),
  placed_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  settled_at      TIMESTAMPTZ,
  bet_place_tx_id BIGINT REFERENCES ledger_transactions(id),
  bet_settle_tx_id BIGINT REFERENCES ledger_transactions(id),
  idempotency_key TEXT NOT NULL,
  client_ip       INET,
  device_fp       TEXT,
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX ON bets (market_id, status);
CREATE INDEX ON bets (user_id, placed_at DESC);
CREATE INDEX ON bets (status) WHERE status IN ('accepted','matched');  -- partial, for open-bet queries
```

Note the **liability** column — critical for lay bets and for wallet locking: we move `liability_minor` from `user_main` to `user_locked` at placement, not `stake_minor`.

### 3.3 Transactions table is the ledger_transactions above

Every `bet.placed` → one `tx` with two entries: `user_main` → `user_locked`.
Every `bet.settled_won` → one `tx` with two entries: `house_liability` → `user_main` (plus return of locked stake).
Every `bet.settled_lost` → one `tx` with two entries: `user_locked` → `house_revenue`.

### 3.4 Supporting tables

- `users` — standard, plus `status` (`active`, `self_excluded`, `frozen`, `limited`), `kyc_status`, `responsible_gaming_limits` jsonb.
- `kyc_records` — immutable append-only; PAN, Aadhaar masked hash, document S3 pointers, verification vendor, decision, reviewer.
- `payment_intents` — gateway-agnostic deposit/withdrawal intents with state machine.
- `risk_events` — every flagged action (velocity, geoloc mismatch, device swap).
- `session_settlement_events` — ball-by-ball raw feed for fancy markets; partitioned by match_id.
- `audit_log` — everything admins do, append-only, shipped to a write-once S3 bucket with Object Lock.

---

## 4. API design (REST + WebSocket)

Keep REST for state-changing + auth; WS for streaming.

### 4.1 Auth

```
POST   /v1/auth/register            { email, phone, password }
POST   /v1/auth/login               → { access_token (15m JWT), refresh_token (30d, httpOnly cookie) }
POST   /v1/auth/refresh
POST   /v1/auth/logout
POST   /v1/auth/2fa/enable
POST   /v1/auth/2fa/verify
POST   /v1/oauth/google             (optional)
```

JWT: `RS256`, short-lived (15m), carries `{ uid, tier, kyc_status, jurisdiction, session_id }`. Refresh token server-side revocable (stored in Redis).

### 4.2 Wallet

```
GET    /v1/wallet                    → { balances: [{account_type, balance, currency}] }
GET    /v1/wallet/transactions?cursor=&limit=
POST   /v1/wallet/deposits           { amount, method, currency }
         → creates payment_intent + returns PG redirect URL
POST   /v1/wallet/withdrawals        { amount, method, destination_id }
GET    /v1/wallet/withdrawals/:id    → state
POST   /v1/wallet/self-exclude       { duration_days }
POST   /v1/wallet/deposit-limit      { daily, weekly, monthly }
```

### 4.3 Catalog / odds

```
GET    /v1/sports/cricket/matches?status=in_play,scheduled
GET    /v1/matches/:id
GET    /v1/matches/:id/markets
GET    /v1/markets/:id                → selections + current odds
```

### 4.4 Bets

```
POST   /v1/bets                      { market_id, selection_id, side, stake, odds, idempotency_key }
         → 201 { bet_id, status:"accepted" }   — idempotent
GET    /v1/bets?status=&cursor=
GET    /v1/bets/:id
POST   /v1/bets/:id/cashout          → current cash-out offer, then accept
POST   /v1/bets/:id/void-request     (admin-only reasonable path)
```

**Bet POST semantics** (critical):

1. API gateway rate-limits (per-user 20/s, global 5k/s).
2. Bet service validates stake > min, odds unchanged (else 409 `ODDS_CHANGED`), market open, user not self-excluded, user KYC ≥ required tier for stake size.
3. Bet service issues a **reservation** against wallet via a gRPC call: `Wallet.Reserve(user_id, liability, idempotency_key)`. Wallet responds `{reservation_id}` atomically.
4. Bet service writes bet row `status=accepted`, emits `bet.placed` to Kafka.
5. Ledger consumer reads event, writes `ledger_transactions` + entries, updates snapshot. If this fails, Kafka DLQ → alert. The reservation ensures funds aren't double-spent even if the ledger write is delayed.
6. Response returns within ~50ms P50 / 200ms P99.

### 4.5 KYC

```
POST   /v1/kyc/session               → returns redirect to provider (Signzy/HyperVerge/Jumio)
POST   /v1/kyc/callback              (webhook, HMAC-verified)
GET    /v1/kyc/status
```

### 4.6 Admin

Full API under `/admin/v1/*`, separate gateway, VPN-gated, separate IAM role, requires WebAuthn + IP allowlist. Every response tagged with `audit_id`.

### 4.7 WebSocket

```
wss://ws.example.com/v1/stream
  → auth via JWT in first frame
subscribe: { "action":"subscribe", "channel":"market:12345" }
events:    { "e":"odds.updated","m":12345,"s":[{"id":1,"back":1.85,"lay":1.87}]}
           { "e":"market.suspended","m":12345 }
           { "e":"bet.settled","id":9999,"outcome":"won","payout":1500 }
```

Heartbeat every 20s; server closes idle sockets at 60s. Backpressure: drop duplicate-within-window odds updates server-side.

---

## 5. Real-time data handling

### 5.1 Feed ingestion

- **Primary feed:** SportsMonk Cricket API (scores, lineups, events).
- **Secondary feed:** Betradar LCT or Sportradar Live Odds / OpticOdds for odds liquidity reconciliation.
- **Never** settle a bet from a single feed. Rule: feed A and feed B must both confirm the event within a 5-second window, or the market stays **suspended** and a trader manually settles.

### 5.2 Ingestor

Lightweight Go process per feed:
- Long-lived HTTP/2 or WebSocket to provider.
- Normalizes to internal event schema (`match.event.v1`).
- Writes raw payload to S3 (WORM bucket, 7-year retention for audit).
- Publishes normalized event to Kafka topic `feed.cricket.v1` keyed by `match_id`.

### 5.3 Odds engine

Consumes feed topic, updates per-market order book (or fixed-odds price table) in memory, publishes `odds.updated` to `odds.v1` topic. This is the **source** of truth for what odds a user sees. User-facing WS gateway subscribes per-market and fans out to subscribed clients.

### 5.4 Market suspension

Every event that can move odds meaningfully (wicket, boundary, over complete) triggers **automatic suspension** on dependent markets for N seconds (configurable per market type). Prevents late-data arbitrage where a user's feed is faster than yours. This is the single most important anti-arbitrage control; bet365/tiger365 both do it aggressively.

### 5.5 Settlement

Consumes the same `feed.cricket.v1` stream. For each `market_closed` event, computes winning selection, writes `market.settled` → Bet Engine consumes → per-bet settlement records → ledger credit/debit. Idempotent on `(market_id, feed_event_id)`.

### 5.6 Session/fancy settlement

Ball-by-ball aggregation is stored in `session_settlement_events` (TimescaleDB hypertable). A worker computes rolling totals per market window, emits market-close events at the boundary ball. This needs dedicated trader tooling in admin for disputes.

---

## 6. Security

### 6.1 Threat model (top of list)

| Threat | Control |
|---|---|
| Courtsiding / fast-data arbitrage | Automatic market suspension on every event; 3–8s delay on in-play bet acceptance (industry standard). |
| Bonus abuse (multi-accounting) | Device fingerprint (FingerprintJS), behavioral clustering, KYC identity graph, wagering requirements enforced at bonus-grant. |
| Credential stuffing | WAF rule, hCaptcha after 3 fails, IP/ASN reputation, mandatory 2FA above deposit limit X. |
| Payment fraud / chargebacks | 3DS2 mandatory; velocity limits on deposit (`amount/hour`, `cards/month`); AVS checks; ML scoring via Kount/Sift. |
| Insider risk (trader/admin collusion) | Admin actions 4-eyes for payouts > threshold; no admin can self-approve; all settlements signed with admin KMS key. |
| SQLi / IDOR | Prepared statements, row-level security in Postgres on user-scoped tables, gateway schema validation. |
| Feed spoofing / MITM | mTLS to feed provider; sign every internal event with HMAC; Kafka ACLs per-service. |
| Odds manipulation via latency | Strict `ODDS_CHANGED` on any delta > 0 — forces client to accept new odds explicitly. |
| Self-exclusion evasion | Block on name + DOB + phone + device; share across operator group if B2B. |
| Responsible gaming | Deposit/loss/session limits enforced in wallet service (hard block); visible UI; reality-checks every 30 min in-play. |

### 6.2 Cryptography & secrets

- AWS KMS for encryption keys; Secrets Manager for DB creds with auto-rotation.
- PAN/Aadhaar never stored in plaintext; stored as HMAC-SHA256 hashes with a keyed pepper in KMS; images in S3 with SSE-KMS, CMK per region.
- JWT RS256, key rotation every 90 days, keys fetched via JWKS.
- All service-to-service traffic mTLS (cert-manager + Linkerd or Istio).

### 6.3 Fraud engine basics

Real-time rules engine (Go service) scoring every bet + deposit + login:
- Velocity (bets/min, stake/min, deposit/hour).
- Geolocation mismatch (IP country ≠ KYC country ≠ device locale).
- Device reputation (FingerprintJS VisitorID history).
- Odds-seeker pattern (bets only on suspended markets within X ms of resume).
- Bonus-hunter pattern (max-stake bonus qualifier → withdraw).
- Graph match (shared device, shared payment instrument across accounts).

Score > threshold → hold withdrawal, require manual review, optionally freeze. Shadow mode for 2–4 weeks before enforcement.

### 6.4 Compliance logging

Every money movement, every admin action, every bet → **append-only audit log in S3 with Object Lock (Compliance mode)**. 7-year retention minimum. Signed with KMS. Regulator-ready.

---

## 7. Scaling strategy

### 7.1 Horizontal

- **Stateless services** (user, catalog, admin, KYC) → ECS/EKS with HPA on CPU + RPS.
- **Bet engine** → sharded by `market_id` (consistent hash); each shard is a single-writer in-memory order book with a hot standby via Raft (HashiCorp Raft lib or etcd). Add shards by resharding during scheduled maintenance windows.
- **Settlement engine** → sharded by `match_id`.
- **WS gateway** → sticky-session-less; Redis Streams as pub-sub; scale with HPA on connection count.

### 7.2 Vertical / DB

- Postgres: Aurora PG Serverless v2 (or provisioned `r7g.4xlarge`+), with read replicas for the API read path. **All writes to primary; reads that require strong consistency (balance check) also to primary.**
- Partition `ledger_entries`, `bets`, `session_settlement_events` by `created_at` month. Drop / archive after N months to ClickHouse.
- Connection pooling via PgBouncer (transaction mode).

### 7.3 Caching

- Match list, market list: Redis, TTL 2s, revalidate on event.
- Odds snapshot: Redis, updated on every price change, never TTL'd (keyed by market:selection).
- User wallet balance: **never cache**. Always read from snapshot table. Cache invalidation bugs = regulator nightmares.

### 7.4 Load profile @ 10k concurrent

Rough estimate (IPL peak, based on industry figures):
- 10k WS connections × 20 subscribed markets = 200k market subscriptions.
- ~100 odds updates/sec/market during in-play → 20k events/sec fan-out pre-dedup, ~5k/sec post-dedup per gateway.
- Bet placement peak: ~2k bets/sec (spike at ball events).
- Deposit rate peak: ~50/sec.
- One Go bet-engine shard handles ~5k bets/sec on `c7g.2xlarge`; shard count = 4 in steady state, 8 at peak.
- Postgres writes: ~10k TPS (bet place + settle + ledger entries). Aurora PG + proper partitioning handles this; if it hurts, move ledger writes to an outbox and batch-insert.

---

## 8. Deployment (AWS)

```
┌──────────────────────────── AWS account (prod) ────────────────────────────┐
│                                                                             │
│   Route53 → CloudFront → WAF → ALB (HTTPS)                                  │
│                                      │                                      │
│   ┌──────────────────────────────────┼──────────────────────────────┐       │
│   │                VPC (10.0.0.0/16, 3 AZs)                         │       │
│   │                                                                 │       │
│   │   Public subnets:     ALB, NAT GWs                              │       │
│   │   Private app subnets:                                          │       │
│   │     EKS nodegroups (Graviton, mixed spot/on-demand):            │       │
│   │       - web / bff (Node, Next.js SSR)                           │       │
│   │       - api-services (Go + Node)                                │       │
│   │       - bet-engine (Go, dedicated nodes, no spot)               │       │
│   │       - ws-gateway (Node uWS, long-lived)                       │       │
│   │                                                                 │       │
│   │   Private data subnets:                                         │       │
│   │     - RDS Aurora PostgreSQL (Multi-AZ, 2 replicas)              │       │
│   │     - ElastiCache Redis (cluster mode, 3 shards × 2 replicas)   │       │
│   │     - MSK Kafka (3 brokers, m7g.large)                          │       │
│   │     - OpenSearch (admin + fraud analytics)                      │       │
│   │     - S3 VPC endpoint                                           │       │
│   │                                                                 │       │
│   │   Shared services:                                              │       │
│   │     - Bastion (SSM-only, no SSH port)                           │       │
│   │     - KMS, Secrets Manager, Certificate Manager                 │       │
│   │     - CloudTrail → S3 (Object Lock)                             │       │
│   └─────────────────────────────────────────────────────────────────┘       │
│                                                                             │
│   Separate AWS accounts: dev, staging, prod-audit (log sink), prod-trading  │
│   (bet engine isolated for blast-radius reduction).                          │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 8.1 Multi-region

Phase 1: single region (`ap-south-1` Mumbai for India / intrastate licensed; `eu-west-2` London for offshore). DR: warm standby in second region with Aurora Global Database + S3 CRR; RPO 1 min, RTO 15 min. Phase 2: active-active only if latency requires it — not before.

### 8.2 CI/CD

- Trunk-based, PR required, 2 reviewers for anything touching wallet/bet/settlement.
- GitHub Actions → build → sign image (Cosign) → push ECR → ArgoCD reconciles → progressive rollout via Argo Rollouts (canary 5% → 25% → 100%).
- Automatic rollback on error-rate or latency SLO breach.

### 8.3 Observability & SLOs

| Service | SLO |
|---|---|
| Bet placement API P99 | < 300 ms |
| Bet placement success rate | > 99.9% |
| Odds update end-to-end (feed → user WS) | < 500 ms P95 |
| Wallet balance consistency | 100% (reconciler runs every 5 min, zero drift tolerance) |
| Settlement completion after market close | < 60s P99 |

---

## 9. Legal & compliance

This is not advice, it's the list you need a gambling-law firm to sign off on before you spend a rupee on engineering:

1. **Licensing.** Sikkim (intrastate only), Nagaland (skill games only), Meghalaya, OR offshore (Curaçao eGaming, MGA Malta, Isle of Man GSC). Each has dramatically different KYC, payout, and reporting rules.
2. **State bans.** Geo-block Tamil Nadu, Andhra Pradesh, Telangana, Karnataka (variable), Odisha, Assam, Nagaland (for betting), Sikkim (for non-intrastate). Use MaxMind + device GPS + phone-number-country triangulation; block on any mismatch.
3. **KYC.** Full KYC (PAN + Aadhaar-via-DigiLocker + selfie liveness) before first withdrawal. Enhanced DD above monthly net deposit ₹10L. Vendors: Signzy, HyperVerge, IDfy.
4. **AML.** PMLA reporting: STR/CTR filings. Transaction monitoring on deposits + withdrawals (sanctions list, PEP, structuring). SAR workflow.
5. **GST.** 28% on face-value stake (not GGR). Architect the ledger so GST component is a separate leg of every bet_place transaction → `gst_payable` account. Monthly GSTR filing.
6. **TDS.** 30% TDS on winnings above ₹10k (Section 194BA — net winnings basis since Apr 2023). Deduct at withdrawal; issue Form 16A.
7. **Responsible gaming.** Deposit/loss/session/wager limits, self-exclusion register (shared across group), reality checks, clear in-app disclosures, 18+ verification.
8. **Advertising.** MIB guidelines 2022 — disclaimers, no celebrity endorsement without license disclosure, no implication of easy income.
9. **Data protection.** DPDP Act 2023 compliance — consent, DPO, data minimization, breach notification within 72 hrs.
10. **T&Cs.** Bet-void rules, market-suspension rules, palpable-error rule (you MUST have one), max-payout caps per match and per day.

---

## 10. What to build first (phasing)

I'd cut this into 4 phases, each a deployable product:

**Phase 0 — Foundation (6–8 weeks)**
Ledger + wallet + KYC + payments + auth. No betting yet. Prove you can move money end-to-end including GST/TDS and reconcile to zero daily.

**Phase 1 — Pre-match cricket, fixed odds (8–10 weeks)**
SportsMonk feed, match odds + toss only. No in-play. Settlement post-match. Admin panel v1. Single region.

**Phase 2 — In-play (10–12 weeks)**
Odds engine, market suspension, WS fan-out, cashout, sessions (first two fancy market types). Trader tools.

**Phase 3 — Full cricket product (ongoing)**
All fancy markets, exchange depth, multi-sport extension points, mobile native apps, responsible-gaming enhancements, fraud engine out of shadow mode.

Do **not** try to ship all of this in one release. The ledger must be bulletproof before a single bet is placed on it.

---

## 11. What I'd do differently from a tiger365-style operator

Concrete, defensible differentiators (not vibes):

1. **Exchange-style order book on the top 3 cricket markets** (match odds, toss, top batsman). Tiger365 is a classic book-maker; giving users back/lay with real depth is a genuine UX and margin-model advantage.
2. **Provably-fair ball-by-ball hash chain** for fancy settlement — publish a cryptographic commit per ball so users can verify session settlement wasn't manipulated. No major operator does this. Builds trust where tiger365's weakness is opacity.
3. **Real-time P&L visualization on bet slip** — Cloudbet / Polymarket do this; traditional books don't.
4. **Hard-coded responsible-gaming defaults** — ship with conservative limits on by default, user opts out, not in. Regulator-friendly and PR-proof.
5. **Open settlement-dispute API** — users can query the exact feed events used for their settlement. Transforms support cost and trust.
6. **Latency budget as a first-class product metric** — expose odds latency in the app. Users who care will choose you; casual users won't notice.

---

## Appendix — critical code paths to write first

Order matters; each step de-risks the next.

1. `TransferService.execute(from, to, amount, idempotency_key, tx_type, ref)` — the only function in the codebase that writes to the ledger. Every other service calls it. Unit test hammer it with parallel workers.
2. Reconciler job — `SUM(ledger_entries) == account_balance_snapshot` for every account, every 5 min. Page on any drift.
3. Payment webhook handler — idempotent, HMAC-verified, deposit-confirmed → `TransferService(pg_suspense → user_main)`. Test a duplicate webhook; test a late webhook; test a webhook for a refunded payment.
4. Bet placement end-to-end test — 1000 concurrent bets on the same market, assert the sum of locked liability == sum of stake-taken, assert no negative balances, assert every bet has a corresponding ledger tx.
5. Settlement replay — take a recorded feed of a real T20, replay it end-to-end into a staging ledger, diff against the expected settlement. Make this your canary test; every release runs it.

If these five things are solid, the rest is commodity CRUD and UI.
