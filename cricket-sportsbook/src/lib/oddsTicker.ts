import { db } from "./db";
import { advanceOneBall, type BallEvent } from "./cricketSim";
import { winnerMarketOdds, sessionRunsOdds, type MatchState } from "./oddsModel";

/**
 * Live engine driving in-play matches forward. Replaces the earlier
 * random-jitter ticker with a real simulation:
 *   • every ~2 s bowls one ball on each live match
 *   • updates runs/wickets/overs + ball-by-ball strip in the DB
 *   • recomputes fair odds from current match state using oddsModel.ts
 *   • publishes odds + score events to SSE subscribers
 *
 * This is the swap-point for a real data feed — replace `advanceState` with a
 * call to a live provider and odds recomputation stays identical.
 */

type Subscriber = (event: FeedEvent) => void;
const subscribers = new Set<Subscriber>();

export type FeedEvent =
  | { type: "odds.updated"; matchId: number; marketId: number; selectionId: number; back: number; lay: number }
  | { type: "match.score"; matchId: number; scoreHome?: string; scoreAway?: string; currentOver?: number; ballsThisOver?: string; event?: string }
  | { type: "market.suspended"; matchId: number; marketId: number }
  | { type: "market.open"; matchId: number; marketId: number };

export function subscribe(cb: Subscriber): () => void {
  subscribers.add(cb);
  return () => subscribers.delete(cb);
}
function publish(ev: FeedEvent) {
  for (const s of subscribers) {
    try { s(ev); } catch { /* slow consumer */ }
  }
}

let started = false;
let handle: ReturnType<typeof setInterval> | null = null;

// In-memory state per match (avoids re-reading full state every tick).
// Invalidated on status change.
const matchStateCache = new Map<number, MatchState>();

async function loadState(matchId: number): Promise<MatchState | null> {
  const m = await db.match.findUnique({ where: { id: matchId } });
  if (!m) return null;
  // Parse current score like "127/3 (14.2)" — if first time, fall back to zero.
  const cached = matchStateCache.get(matchId);
  if (cached) return cached;

  const score = parseScore(m.scoreHome) ?? { runs: 0, wkts: 0 };
  const state: MatchState = {
    format: (m.format as MatchState["format"]) ?? "T20",
    currentRuns: score.runs,
    currentWickets: score.wkts,
    currentOver: m.currentOver ?? 0,
    homeBatting: true,
    chasing: false
  };
  matchStateCache.set(matchId, state);
  return state;
}

function parseScore(s: string | null | undefined) {
  if (!s) return null;
  const m = s.match(/(\d+)\/(\d+)/);
  if (!m) return null;
  return { runs: Number(m[1]), wkts: Number(m[2]) };
}

function formatScore(state: MatchState) {
  return `${state.currentRuns}/${state.currentWickets} (${state.currentOver.toFixed(1)})`;
}

async function tickMatch(matchId: number) {
  const state = await loadState(matchId);
  if (!state) return;

  const { next, event } = advanceOneBall(state);
  matchStateCache.set(matchId, next);

  // Persist score + ball-by-ball
  const m = await db.match.findUnique({ where: { id: matchId } });
  if (!m) return;
  const balls = (m.ballsThisOver ?? "").split(",").filter(Boolean);
  balls.push(event.symbol);
  const trimmed = balls.slice(-6).join(",");
  await db.match.update({
    where: { id: matchId },
    data: {
      currentOver: next.currentOver,
      ballsThisOver: trimmed,
      scoreHome: formatScore(next),
      status: next.currentWickets >= 10 || next.currentOver >= formatOvers(next.format) ? "COMPLETED" : m.status
    }
  });
  publish({
    type: "match.score",
    matchId,
    scoreHome: formatScore(next),
    currentOver: next.currentOver,
    ballsThisOver: trimmed,
    event: event.symbol
  });

  // Refresh odds for this match's markets.
  await refreshMatchOdds(matchId, next);

  // Transient suspension — only on the main winner markets (bookmaker + match_odds).
  // Fancy markets stay live, matching real-exchange behaviour.
  if (event.wicket) {
    const markets = await db.market.findMany({
      where: {
        matchId,
        status: "OPEN",
        marketType: { in: ["bookmaker", "match_odds"] }
      }
    });
    for (const mk of markets) {
      await db.market.update({ where: { id: mk.id }, data: { status: "SUSPENDED" } });
      publish({ type: "market.suspended", matchId, marketId: mk.id });
    }
    setTimeout(async () => {
      for (const mk of markets) {
        const fresh = await db.market.findUnique({ where: { id: mk.id } });
        if (fresh?.status === "SUSPENDED") {
          await db.market.update({ where: { id: mk.id }, data: { status: "OPEN" } });
          publish({ type: "market.open", matchId, marketId: mk.id });
        }
      }
    }, 2500);
  }
}

function formatOvers(format: MatchState["format"]) {
  return ({ T20: 20, ODI: 50, Test: 90, T10: 10, Hundred: 16.4 })[format];
}

async function refreshMatchOdds(matchId: number, state: MatchState) {
  const match = await db.match.findUnique({
    where: { id: matchId },
    include: {
      markets: {
        where: { status: { in: ["OPEN", "SUSPENDED"] } },
        include: { selections: { orderBy: { sortOrder: "asc" } } }
      }
    }
  });
  if (!match) return;
  const winner = winnerMarketOdds(state);
  for (const mk of match.markets) {
    if (mk.marketType === "match_odds" || mk.marketType === "bookmaker") {
      const [home, away] = mk.selections;
      if (home) {
        const { back, lay } = winner.home;
        await db.selection.update({ where: { id: home.id }, data: { backOdds: back, layOdds: lay } });
        publish({ type: "odds.updated", matchId, marketId: mk.id, selectionId: home.id, back, lay });
      }
      if (away) {
        const { back, lay } = winner.away;
        await db.selection.update({ where: { id: away.id }, data: { backOdds: back, layOdds: lay } });
        publish({ type: "odds.updated", matchId, marketId: mk.id, selectionId: away.id, back, lay });
      }
    } else if (mk.marketType === "session_runs") {
      // Parse the window from the title "India 10 over runs" → 10 overs
      const m = mk.title.match(/(\d+)\s*over/i);
      if (m) {
        const windowEnd = Number(m[1]);
        const { line, under, over } = sessionRunsOdds(state, 0, windowEnd);
        const [underSel, overSel] = mk.selections;
        if (underSel) {
          await db.selection.update({
            where: { id: underSel.id },
            data: { backOdds: under.back, layOdds: under.lay, name: `Under ${line}` }
          });
          publish({ type: "odds.updated", matchId, marketId: mk.id, selectionId: underSel.id, back: under.back, lay: under.lay });
        }
        if (overSel) {
          await db.selection.update({
            where: { id: overSel.id },
            data: { backOdds: over.back, layOdds: over.lay, name: `Over ${line}` }
          });
          publish({ type: "odds.updated", matchId, marketId: mk.id, selectionId: overSel.id, back: over.back, lay: over.lay });
        }
      }
    }
  }
}

export function startTicker() {
  if (started) return;
  started = true;

  handle = setInterval(async () => {
    try {
      const live = await db.match.findMany({
        where: { status: "IN_PLAY" },
        select: { id: true }
      });
      for (const m of live) {
        await tickMatch(m.id).catch((e) => console.error("[ticker]", m.id, e?.message));
      }

      // Keep the demo "alive": if no live match is running, take the most
      // recently-finished one and reset it to early-game state so users
      // always see something in play.
      if (live.length === 0) {
        await resurrectOneMatch().catch((e) => console.error("[resurrect]", e?.message));
      }
    } catch (err) {
      console.error("[ticker] top-level error", err);
    }
  }, 2500);
}

async function resurrectOneMatch() {
  const m = await db.match.findFirst({
    where: { status: { in: ["COMPLETED", "ABANDONED"] } },
    orderBy: { id: "asc" }
  });
  if (!m) return;
  // Reset any settled markets on that match back to OPEN so they re-tick.
  await db.match.update({
    where: { id: m.id },
    data: {
      status: "IN_PLAY",
      scoreHome: "0/0 (0.0)",
      scoreAway: null,
      currentOver: 0,
      ballsThisOver: ""
    }
  });
  await db.market.updateMany({
    where: {
      matchId: m.id,
      status: { in: ["SETTLED", "VOIDED", "SUSPENDED", "CLOSED"] }
    },
    data: { status: "OPEN", settledAt: null, closedAt: null, winningSelectionId: null }
  });
  matchStateCache.delete(m.id);
  console.log(`[resurrect] reset match ${m.id} for demo loop`);
}

export function stopTicker() {
  if (handle) clearInterval(handle);
  handle = null;
  started = false;
  matchStateCache.clear();
}
