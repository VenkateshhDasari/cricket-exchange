# Indian Cricket Exchange — UI/UX Clone Spec

**Target form factor:** web (desktop + mobile-web) + native app.
**Source pattern:** the "standard Indian cricket exchange" UX shared by Betfair/Fairplay/Sky247/tiger365/Diamond/Lotus/Mahadev — built on the BetConstruct/SBTech/white-label template. This spec is the common structure; nothing here is specific to any one operator.

**Hard design rules (inherited from Pulse repo):**
- No `slate-*`/`gray-*`/`blue-*`/`green-*`/`red-*` Tailwind classes — CSS variables only.
- Icons: `lucide-react` only.
- Tables follow mandatory responsive pattern (`card overflow-hidden w-full` → `w-full overflow-x-auto` → `minWidth: max-content`).
- Never compress tables on mobile; scroll horizontally instead.

---

## 1. Information architecture

```
/                            Home (live matches strip + featured)
/in-play                     In-play lobby
/upcoming                    Pre-match lobby
/sports/cricket              Cricket landing
/match/:id                   Match detail — the core surface
/match/:id/markets/:market   Deep-linkable market panel
/my-bets                     Bet history (tabs: open, settled, cashed-out)
/my-bets/:id                 Single bet view with settlement breakdown
/wallet                      Balance, transactions, deposit, withdraw
/account                     Profile, KYC, limits, self-exclusion
/rules                       Betting rules per market type
/help                        RG resources
```

Admin (separate surface, off-brand UI):
```
/admin/matches               Match + market management
/admin/traders/trading       Live trading workstation (suspend/resume/price override)
/admin/risk                  Risk alerts queue
/admin/users                 User search + action
/admin/payouts               Withdrawal approval queue
/admin/audit                 Immutable audit stream
```

---

## 2. Core screen: Match Detail `/match/:id`

This is the screen users live on. Must work as well on a 5.5" phone as on a 27" monitor.

### 2.1 Layout — desktop (≥1280)

```
┌─────────────────────────────────────────────────────────────────────────────┐
│  Top bar (global nav)                                                        │
├─────────────────────────────────────────────────────────────────────────────┤
│  Match header:                                                               │
│  IND vs AUS · T20 · 15 Apr 2026 · LIVE — Ball-by-ball mini-scorecard        │
│  IND 127/3 (14.2)   CRR 8.84   RRR 9.50                                      │
├──────────────────────────────────────────────┬──────────────────────────────┤
│  Left column — market tabs                   │  Right column — BET SLIP     │
│  [Match Odds] [Bookmaker] [Fancy] [Over-by]  │  (sticky, 360px)             │
│  [Premium] [Session] [Player] [Toss]         │                              │
│                                              │  Open Bets (collapsible)     │
│  Selected tab content (see 2.2)              │  Matched / Unmatched tabs    │
│                                              │                              │
│  Live scorecard footer strip                 │  Quick-stakes:               │
│  Partnership · This Over · Last 6 balls      │  [100][500][1000][5k][10k]   │
│                                              │  Stake input · Accept any    │
│                                              │  odds toggle · Place Bet     │
└──────────────────────────────────────────────┴──────────────────────────────┘
```

### 2.2 Layout — mobile (< 768)

Single-column, tab-as-dropdown, bet slip is a **bottom sheet** that slides up when a price is tapped.

```
┌─────────────────────────────────────────┐
│  Back arrow  · IND vs AUS LIVE         │
├─────────────────────────────────────────┤
│  Scorecard row (condensed)              │
│  IND 127/3 (14.2) · Partnership 34(22)  │
├─────────────────────────────────────────┤
│  Tabs (horizontal scroll, sticky):      │
│   Match Odds · Fancy · Over · Player   │
├─────────────────────────────────────────┤
│  Selected market rows (see 2.3)         │
│  ...                                    │
├─────────────────────────────────────────┤
│  Last 6 balls strip (horizontal)        │
└─────────────────────────────────────────┘
  [ Bet slip bottom sheet — up when tapped ]
```

### 2.3 Market row — the canonical component

Every market on every sport reduces to this one component. Two variants.

#### 2.3.1 Back/Lay row (Match Odds, Bookmaker)

```
┌────────────────────────────────────────────────────────────────────────────┐
│  Selection name           Back3 · Back2 · Back1 │ Lay1 · Lay2 · Lay3       │
│  India                    1.78    1.80    1.82  │ 1.84    1.86    1.88     │
│                           ₹2.1L   ₹3.4L  ₹12K  │ ₹8K    ₹2.9L   ₹1.7L    │
│  Australia                2.10    2.12    2.14  │ 2.16    2.18    2.20     │
│                           ₹98K    ₹4.1L  ₹6K   │ ₹11K   ₹3.2L   ₹88K     │
└────────────────────────────────────────────────────────────────────────────┘
```

- Back side uses `var(--info)` tinted background (light cyan in Indian convention).
- Lay side uses `var(--danger-soft)` tinted background (light pink).
- Best-price cells (Back1, Lay1) are slightly larger + bolder.
- Tapping a cell adds to bet slip with that odds.
- Volume number beneath each cell (₹ depth). Truncate to K/L/Cr.
- On price update, cell flashes `var(--warning)` for 200ms then settles.
- On suspension, the whole row overlays a `SUSPENDED` ribbon and cells go non-interactive (opacity 0.4).

#### 2.3.2 Yes/No row (Fancy, Session, Over-runs)

```
┌────────────────────────────────────────────────────────────────────────────┐
│  India 10 Over Runs      │   No 78  (0.95)   │   Yes 80  (0.95)            │
│  Wickets in 20 overs     │   No  5  (1.00)   │   Yes  5  (1.00)            │
└────────────────────────────────────────────────────────────────────────────┘
```

- "No" cell pink; "Yes" cell cyan (Indian fancy convention — don't swap or users complain).
- Fancy is price-at-rate, not back/lay. Single cell per side.
- Price left = line; price right = odds (rate).

### 2.4 Bet slip — the money-making UI

States: empty, populated (single), populated (multi), placing, placed, error.

**Populated single (desktop):**
```
╔══════════════════════════════════════════╗
║ BET SLIP · Match Odds                    ║
╠══════════════════════════════════════════╣
║ ✓ India · BACK                          ║
║   Odds:  1.82            [ − ]         ║
║   Stake: ₹ ______  [ Fast ▾ ]            ║
║   ── 100 · 500 · 1K · 5K · 10K · MAX ── ║
║                                          ║
║   Potential profit: ₹ 820.00             ║
║   Liability:        ₹ 1,000.00           ║
║                                          ║
║ ○ Accept any odds change                 ║
║ ○ Accept better odds only                ║
║ ● Reject if odds move                    ║
║                                          ║
║ ╔══════════════════════════════════════╗ ║
║ ║        PLACE BET (₹ 1,000)          ║ ║
║ ╚══════════════════════════════════════╝ ║
╚══════════════════════════════════════════╝
```

**Rules:**
- Default to "Reject if odds move" — regulators like this, and it prevents user anger when prices jitter.
- Fast-stakes are user-configurable in settings (persist per user).
- `MAX` computes min(available_balance, per-bet-limit, per-market-liability-cap).
- Placing enters optimistic state: row grays out, spinner; on 200 it shows green "Matched ₹1,000 @ 1.82"; on 409 `ODDS_CHANGED` it surfaces the new odds and user must re-confirm.
- For lay bets, the top shows **Liability** first, stake second (inversion is important — lay confusion is the single biggest UX complaint on exchanges).

### 2.5 Open bets panel

Tabs: `Matched` · `Unmatched` · `Cashed out`.

Each row:
```
IND v AUS · Match Odds · India BACK · 1.82 · ₹1000
Placed 14:32:11 · Matched · P/L (live): +₹140
[ Cash out ₹1,140 ]   [ Cancel (unmatched only) ]
```

- Live P/L updates over WS as odds change. This is the retention hook.
- Cashout shows the current offer; animated briefly when it changes.
- Unmatched bets show a cancel button. Matched bets don't.

---

## 3. In-play lobby `/in-play`

Grid of live matches, grouped by sport. Cricket first. Each card:

```
┌──────────────────────────────────────────┐
│ ● LIVE · T20                             │
│ IND 127/3 (14.2)                         │
│ AUS 165/7 (20.0)                         │
│ ─────────────────                        │
│ Match Odds:  IND 1.82  AUS 2.14          │
│ 52 markets · 2,314 bets placed           │
└──────────────────────────────────────────┘
```

Card tap → match detail.

Sort options: trending (bet volume), starting soon, league (IPL, BBL, PSL, Int'l).
Filter: sport, league, format (T20, ODI, Test, T10).

---

## 4. Design tokens (proposed additions to `globals.css`)

Keep the Pulse warm-stone base (neutral surfaces); add betting-specific accents:

```css
:root {
  /* existing pulse tokens... --surface, --ink, --accent, etc. */

  /* betting-specific */
  --back:         #72bbef;    /* cyan — "back" side */
  --back-soft:    #e8f4fc;
  --back-strong:  #389ad3;

  --lay:          #faa9ba;    /* pink — "lay" side */
  --lay-soft:     #fce8ec;
  --lay-strong:   #d06b81;

  --odds-flash:   #ffd66b;    /* short flash on update */

  --live-dot:     #e53935;
  --suspended:    #9ca3af;    /* muted gray strip */
}
```

Typography:
- Odds numbers: tabular figures, monospace-ish (use `font-variant-numeric: tabular-nums`) so they don't dance on update.
- Scorecard: same.
- Reuse Pulse's Instrument Serif for match titles, DM Sans for body.

---

## 5. Real-time interaction spec

### 5.1 Odds updates
- Single WebSocket per session. Subscribe to `match:ID` on match detail page → server pushes all market updates for that match.
- Client applies updates by selection_id + market_id; React Context + Zustand store for bet slip, odds live in a normalized ref-counted map.
- Flash animation: `animate [background: var(--odds-flash) → transparent] 220ms ease-out`.
- If the delta on a price currently in the bet slip exceeds threshold, the "Place Bet" button turns into "Accept new odds: 1.78 → 1.76" (explicit reconfirm).

### 5.2 Market suspension
- Server emits `market.suspended` — client overlays the market with a `SUSPENDED` diagonal stripe + disables cells.
- Any pending unmatched bets pause; "Suspended" pill appears in open bets.
- Automatic resumption emits `market.open`; cells animate back in.

### 5.3 Ball-by-ball ticker
- Bottom strip on match detail — a horizontal list of the last 36 balls (6 overs).
- Each ball shown as a pill: `1`, `4`, `6`, `W`, `·` (dot), `wd`, `nb`, etc. Coloured per ball outcome.
- Whole strip shifts left on new ball (CSS transform, not re-render).

### 5.4 Cashout pulse
- Cashout offer updates every ~500ms for an open bet. UI shows the number ticking smoothly via interpolation (don't just snap — it looks bad and causes misclicks).
- Accept locks the offer for 2s; if feed moves, show `Offer updated — confirm?` and require a second tap.

---

## 6. Bet slip business rules (user-facing)

These must be visible on the slip itself, not buried in T&Cs:

- "Min bet: ₹100" (configurable per market).
- "Max per bet: ₹X" (per user tier).
- "Max payout per match: ₹Y".
- "Odds may change before matching — choose your tolerance."
- On lay bets, a prominent `Liability` line, not just `Profit`.

---

## 7. Responsible-gaming interjections

Non-dismissable, regulator-pleasing:

- **Reality check** every 30 minutes of active in-play session: modal showing session duration, net P/L, deposits this session. User must acknowledge.
- **Limit-raised cooldown:** if user raises a deposit limit, new limit takes effect 24h later (cannot raise mid-tilt).
- **Loss-limit banner:** soft banner at 80% of daily loss limit.
- **Self-exclusion link** visible on every wallet and deposit screen.
- **"You've been betting for 2 hours" notice** at session 120 min with a "Take a break" CTA.

---

## 8. KYC flow (Sikkim-specific)

Progressive KYC — don't force it all upfront.

| Trigger | KYC step |
|---|---|
| Register | Phone OTP + email + Sikkim PIN code check |
| First deposit | PAN verification (NSDL) |
| First withdrawal | Aadhaar DigiLocker + selfie liveness + bank penny-drop |
| Monthly net deposit > ₹2L | Enhanced DD — address proof document, source-of-funds declaration |
| Sanctions hit | Blocked + manual review |

Each step is a bottom-sheet (mobile) / modal (desktop) with a **progress stepper**: `Phone → Email → PAN → Aadhaar → Bank → Done`.

---

## 9. Admin trading workstation (web-desktop only)

Dense, high-information-density screen. Reuse Pulse's `.table-*` classes.

```
┌──────────────────────────────────────────────────────────────────────┐
│ Match: IND v AUS T20 · Live · 14.2 overs · CRR 8.84                  │
├──────────────────────────────────────────────────────────────────────┤
│ Markets (filter/search)                    │ Exposure heatmap        │
│ ─────────────────────────────────────       │ (per selection,         │
│ Match Odds           open   ₹12.4L in       │  bar chart of liability)│
│ Session 6 over       open   ₹3.2L  in       │                         │
│ Fall of Wicket       susp   ₹0     in       │ Risk alerts:            │
│ ...                                         │ · user_9823 +₹4.2L in   │
│                                             │   Session 10 (velocity) │
│ Bet stream (live tail, filterable):         │ · user_5567 geo mismatch│
│ 14:32:11 user_1 India BACK 1.82 ₹1,000      │                         │
│ 14:32:12 user_9823 Aus BACK 2.20 ₹50,000 ⚠  │ Feed status:            │
│ ...                                         │ · SportsMonk    OK       │
│                                             │ · Betradar      OK       │
│ Actions: [Suspend market] [Void bets]       │ · Latency ΔA-B: 420ms   │
│          [Override price] [Settle manually] │                         │
└──────────────────────────────────────────────────────────────────────┘
```

Key behaviours:
- Suspend/resume is a single click; logged with reason-code (dropdown: "Wicket event", "Feed disagreement", "Manual review"). 4-eyes not required for suspension, required for price override and manual settlement.
- Price override writes to the odds engine via a signed admin channel; shows banner to all affected users for 3s.
- Manual settlement requires reason + attaches audit record.

---

## 10. Build order for the UI

1. Design-token additions to `globals.css` (back/lay colors, odds-flash).
2. Tabular-number odds display + flash animation primitive (reuse everywhere).
3. Market row component (back/lay and yes/no variants) — **this is ~40% of the product**.
4. Match detail layout (desktop + mobile).
5. Bet slip (single) + placement flow + error handling.
6. WebSocket client + odds store.
7. In-play lobby + search/filter.
8. Open bets + cashout.
9. Bet history + settlement breakdowns.
10. Wallet surfaces (deposit, withdraw, transactions).
11. KYC progressive flow.
12. Admin trading workstation.
13. Multi-bet slip (parlay) — can defer to phase 3.

Every one of these should ship behind a feature flag and be usable by a trader on staging before release.

---

## 11. What you're *not* copying from tiger365-style sites

Deliberate differences for trust and longevity:

- **No "agent hierarchy" surfaces.** These are the Mahadev-model tell; regulators flag them instantly. If you need partner/affiliate tracking, do it via clean affiliate codes, server-side only.
- **No cryptocurrency surfaces.** Deposits are UPI / NetBanking / IMPS only. Say so clearly.
- **No pop-up offers mid-bet.** Sleazy UX and hostile to RG compliance.
- **No chat/customer-ops in the app where agents can coach users.** Do support via email/ticket only, or a tightly-scoped templated chat.
- **Full transparent settlement trail** on every bet detail page — "we settled this based on feed event X at 14:47:03". This is your biggest trust differentiator vs offshore books.

---

## 12. Prototyping path

Given we use Stitch in this workspace: the fastest route to a clickable demo is:

1. Create a Stitch project "cricket-sportsbook-ui".
2. Apply a design system matching the Pulse palette + back/lay tokens.
3. Generate screens: in-play lobby, match detail, bet slip placement, open bets, wallet, KYC flow, admin trading. 7 screens.
4. Review with stakeholders.
5. Port to Next.js/React Native using real components.

I can kick off step 1–3 when you say go. It won't be the production UI, but it'll be good enough to validate the structure with traders, compliance, and design before a single line of React gets written.
