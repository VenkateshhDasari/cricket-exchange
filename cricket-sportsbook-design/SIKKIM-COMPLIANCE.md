# Sikkim Licence — Compliance & Technical Tuning

**Scope:** operating under the Sikkim Online Gaming (Regulation) Act 2008, as amended 2015, with the platform also serving as a B2B white-label for externally-licensed operators (Curaçao/MGA) in other markets.

This document modifies the master `ARCHITECTURE.md`. Where they conflict, this document wins for the Sikkim-licensed tenant.

---

## 1. Legal framing you must internalize

| Item | Sikkim position |
|---|---|
| Governing law | Sikkim Online Gaming (Regulation) Act 2008 + Rules 2009, **as amended by the 2015 Amendment Act** |
| Licence authority | Finance, Revenue and Expenditure Department, Govt of Sikkim |
| Geographic scope | **Intranet only, within Sikkim boundaries.** Physical presence of the bettor is required. |
| Permitted games | Roulette, Black Jack, Pontoon, Punto Banco, Bingo, Casino Brag, Poker, Poker Dice, Baccarat, Chemin-de-fer, Backgammon, Keno, Super Pan 9, **sports betting (including cricket)** |
| Licence fee | Payable to state; structure defined in Rules. Not huge but material. |
| Revenue tax | Flat % of GGR to state treasury (under the Rules). **In addition to** central GST and TDS. |
| Central taxes | GST 28% on face value of bet; TDS 30% on net winnings > ₹10k (s.194BA) |
| Advertising | MIB guidelines 2022 apply; cannot advertise to states where betting is prohibited |
| RG requirements | Sikkim rules mandate self-exclusion, deposit limits, and age verification. Follow these as a **floor**, not a ceiling |
| Regulator audit | Books must be inspectable; technical audit of the RNG/betting engine may be required |

**Non-negotiable:** every bet accepted must have evidence the user was physically in Sikkim at the time of placement. If you cannot prove this, you are operating outside licence.

---

## 2. Architecture changes vs master doc

### 2.1 Multi-tenant platform model

You're running two "tenants" on the same codebase:

- `tenant = sikkim_intrastate` — Sikkim licence, geo-restricted, full Indian KYC/GST/TDS stack.
- `tenant = whitelabel_<operator>` — licensed elsewhere (Curaçao/MGA/IOM). Each operator gets its own isolated schema + payment rails + RG config.

Implementation:
- Every service takes `tenant_id` as a first-class parameter, propagated in JWT claim.
- Postgres schema-per-tenant (`sikkim_intrastate`, `op_alpha`, `op_beta`). Shared catalog schema for matches/markets/odds (one feed, many tenants).
- Separate KMS keys per tenant. Separate S3 buckets per tenant for KYC/audit artefacts.
- Wallet ledger is **per tenant** — never mix tenant balances in one account tree.
- Admin panel is tenant-scoped; operator admins never see other operators.

### 2.2 Geo-gating (the compliance-critical part for Sikkim)

Intrastate requires **belt-and-braces** location proof. Ship all five; fail-closed if any fail.

1. **Phone number.** `+91-` numbers with Sikkim-registered SIM only (telco home-location-register check via MSISDN lookup — partner: TRAI-approved aggregator).
2. **IP geolocation.** MaxMind GeoIP2 Precision + IP-API cross-check. Both must return Sikkim. VPN/proxy detection via IPQualityScore → hard-block.
3. **GPS** (mobile app mandatory for this market). `CoreLocation` / `FusedLocationProvider` with `kCLLocationAccuracyBest`; reject if mock-location is enabled (Android `Settings.Secure.ALLOW_MOCK_LOCATION`, iOS pose check). Coordinate must fall inside the Sikkim polygon (use the official cadastral boundary GeoJSON from survey of India).
4. **Cell tower triangulation** where available — sanity-check GPS.
5. **KYC address.** PAN + Aadhaar address on file must be a Sikkim PIN code (737xxx). Cross-check on every withdrawal.

Enforcement: on **every** bet placement, not just login. If geo drifts mid-session (user travels out of Sikkim during a match), open positions remain but new bets are refused. Reverify every 15 min.

**Event logged:** `geo_check.v1` with all five signals + decision. Regulator will ask.

For intrastate web access, expose the service only via a Sikkim-state-networks-only subdomain where feasible; the mobile app is the primary product.

### 2.3 Payments (India-licensed rails only)

No offshore aggregators. No informal UPI. No crypto.

**In-scope rails:**
- UPI collect/intent via licensed PA/PG (Razorpay, Cashfree, PayU, BillDesk).
- NetBanking via same PG.
- IMPS/NEFT/RTGS for withdrawals only, to the bank account on KYC file (name match mandatory).
- No cards, initially. (Card networks periodically block gaming MCC 7995 in India; don't build on sand.)

**Payment architecture changes:**
- PG must be onboarded with **Betting/Gaming MCC** and written acknowledgement of the Sikkim licence. Many PGs refuse this outright — confirm in writing before integrating. Razorpay's real-money-gaming stack is the most mature path.
- Deposit to withdrawal name-match enforced: withdrawal destination VPA/account holder name must match KYC name (PAN-linked). No third-party withdrawals. Ever.
- Withdrawal hold period: 24 hours on first withdrawal, same-day thereafter. Fraud holds override this.
- GST pre-deduction: 28% on stake face value deducted at bet placement, booked to `gst_payable` account. Monthly remittance to GST portal via reconciled export.

### 2.4 KYC / AML stack

**Mandatory Indian stack — no offshore KYC providers:**

| Check | Vendor options | When |
|---|---|---|
| PAN verification (NSDL) | Signzy, HyperVerge, Digio, IDfy | Before first deposit |
| Aadhaar via DigiLocker | Digio, Signzy | Before first withdrawal (mandatory Offline e-KYC — XML + share code) |
| Selfie liveness + face match vs Aadhaar photo | HyperVerge, IDfy | Before first withdrawal |
| Bank account name match (penny-drop) | Setu, Cashfree, Razorpay | Before first withdrawal |
| Sanctions / PEP screening | Fintelle, Refinitiv World-Check (via IDfy) | Onboarding + daily re-screen |
| Age verification | Derived from PAN/Aadhaar DOB — **21+** (Sikkim specific, not 18) | Registration |

**Age floor is 21 under Sikkim rules**, not 18 — this is a common trip-up. Bake the `min_age` into tenant config, not a hardcoded constant.

AML / PMLA:
- Transaction monitoring rules engine: structuring patterns (multiple deposits just under ₹50k), rapid deposit-bet-withdraw without meaningful play, deposit-source/withdraw-destination mismatch, velocity outliers.
- STR (Suspicious Transaction Report) and CTR (Cash Transaction Report) filing workflow in admin. FIU-IND filings via Reserve Bank's FINnet portal.
- PMLA record retention: 5 years post account closure, minimum. Use it as 10 — costs nothing and covers edge cases.

### 2.5 Tax ledger changes

Add to the accounts table:
- `gst_payable` (house) — credited 28% of face value at bet placement.
- `tds_payable` (per user, or house pool) — accrual of TDS on settled winnings.
- `state_gaming_tax_payable` (house) — Sikkim's GGR share.

TDS specifics (s.194BA, effective Apr 2023):
- 30% of **net winnings** at withdrawal, and on year-end balance if not withdrawn.
- "Net winnings" formula: `closing_balance + total_withdrawals - opening_balance - total_deposits - non_taxable_amount`.
- Issue Form 16A quarterly; TRACES reconciliation every filing.
- Users with PAN not linked to Aadhaar: TDS at 40% (treated as "no PAN").
- TDS engine must be a dedicated service — it's the highest-risk finance code you'll write. Single entry point; property-tested; reconciled daily.

### 2.6 Responsible-gaming defaults (Sikkim-tuned)

Ship **on by default**, user can raise only after KYC:

| Limit | Default | Max (user can raise to) |
|---|---|---|
| Daily deposit | ₹5,000 | ₹2,00,000 |
| Weekly deposit | ₹25,000 | ₹10,00,000 |
| Monthly deposit | ₹75,000 | ₹30,00,000 |
| Single bet stake | ₹10,000 | ₹5,00,000 |
| Session length | 2 hours | 4 hours |
| Reality check | every 30 min in-play | (fixed) |
| Cooling off | available 24h / 7d / 30d / 6mo | — |
| Self-exclusion | available 6mo / 1yr / 5yr / permanent | — |

**Self-exclusion register is shared** across all tenants on the platform — a user self-excluded from your Sikkim tenant cannot sign up on a white-label tenant you host. Match on PAN hash + Aadhaar hash + phone hash + device graph.

### 2.7 Regulator audit interface

Build these from day one, not retrofitted:

- **Event export API** — query any match/bet/settlement with full trail, JSON export signed with KMS.
- **Ledger extract** — SHA-256-chained daily extract, write-once S3 with Object Lock, 7-year retention.
- **Trader-decision log** — every manual market suspension/resume/settlement override is logged with admin ID, reason code, WebAuthn attestation.
- **Feed-event archive** — raw SportsMonk and Betradar payloads in S3 Glacier Deep Archive after 90 days, indexed by `(match_id, timestamp)`.
- **Regulator read-only dashboard** — separate IAM role, no write access, can pull reports on demand.

Sikkim FRED has the right to inspect; assume they will, eventually. Building this post-hoc is 10x the cost.

---

## 3. What this means for the ARCHITECTURE.md phasing

Amend phase 0 to add:

- Tenant model in every table and service from day one. Retrofitting multi-tenancy is expensive.
- Geo-gating service (dedicated microservice, called by bet-placement and login flows). Build before any bet engine work.
- KYC vendor integration. Sikkim-compliant providers only.
- Razorpay real-money-gaming onboarding (start this in week 1 — **it takes 6–10 weeks**).
- TDS/GST engine. Not an afterthought. Part of the ledger or you'll refactor it painfully later.

Phase 1 gate-check before launch: regulator-facing walkthrough of geo-gating, KYC, payment rails, RG, audit exports. If any of these are hand-wavy, do not launch.

---

## 4. Single biggest risk

**Your PG will be your single point of failure.**

Razorpay (and peers) periodically pause real-money-gaming MCC onboarding when RBI posture shifts. Card networks block gaming MCC without warning. UPI aggregators get put on NPCI review.

Mitigation: onboard **two** PGs with full MCC 7995 + signed gaming authorisation, run both live from day one with a kill-switch to shift volume. Budget for 15–20% of transactions failing and having to be retried on the alternate PG. Bake this into the payment-intent state machine: `initiated → pg_selected → routed_to_pg_A → failed → routed_to_pg_B → succeeded`.

The engineering is not the hard part of this business. The PG onboarding is.
