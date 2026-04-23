/**
 * Ball-by-ball cricket simulator.
 *
 * Drives a live match forward one ball at a time with plausible outcome
 * weights (dots, 1s, 4s, 6s, wickets, wides). The simulator is state-machine
 * pure — given a MatchState, it returns the next MatchState + the event.
 * Integrating into the DB / SSE fanout lives in oddsTicker.ts.
 */

import type { MatchState } from "./oddsModel";

export type BallEvent = {
  type: "dot" | "one" | "two" | "three" | "four" | "six" | "wicket" | "wide" | "noball";
  runsScored: number;
  wicket: boolean;
  symbol: string; // compact for UI ("W", "4", "6", ".", "1", "wd", "nb")
};

type Weights = Record<BallEvent["type"], number>;

// Format-tuned ball outcome distributions. Higher run-rate formats have more
// boundaries / wickets, slower formats more dots.
const WEIGHTS: Record<MatchState["format"], Weights> = {
  T20:     { dot: 32, one: 28, two: 8,  three: 2, four: 12, six: 6, wicket: 5, wide: 4, noball: 3 },
  Hundred: { dot: 30, one: 28, two: 8,  three: 2, four: 14, six: 8, wicket: 5, wide: 3, noball: 2 },
  T10:     { dot: 25, one: 25, two: 10, three: 2, four: 15, six: 10, wicket: 6, wide: 4, noball: 3 },
  ODI:     { dot: 40, one: 32, two: 8,  three: 2, four: 9,  six: 3, wicket: 3, wide: 2, noball: 1 },
  Test:    { dot: 55, one: 28, two: 6,  three: 1, four: 6,  six: 1, wicket: 2, wide: 1, noball: 0 }
};

const SYM: Record<BallEvent["type"], string> = {
  dot: ".",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  six: "6",
  wicket: "W",
  wide: "wd",
  noball: "nb"
};

const RUNS: Record<BallEvent["type"], number> = {
  dot: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  six: 6,
  wicket: 0,
  wide: 1,
  noball: 1
};

/** Sample a ball outcome using the weights for this format. */
export function sampleBall(format: MatchState["format"], wickets: number): BallEvent {
  // As wickets mount, reduce boundary chance, increase dots.
  const w = { ...WEIGHTS[format] };
  if (wickets >= 5) {
    w.four = Math.max(2, w.four - 3);
    w.six = Math.max(1, w.six - 2);
    w.dot += 5;
  }
  if (wickets >= 8) {
    w.wicket += 3;
    w.dot += 3;
  }
  const total = Object.values(w).reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (const [k, v] of Object.entries(w)) {
    r -= v;
    if (r <= 0) {
      const type = k as BallEvent["type"];
      return { type, runsScored: RUNS[type], wicket: type === "wicket", symbol: SYM[type] };
    }
  }
  return { type: "dot", runsScored: 0, wicket: false, symbol: "." };
}

/**
 * Advance match state by one legal ball (or extra).
 * Wides/no-balls add runs but don't count towards the over.
 * Returns the new state + the event that happened.
 */
export function advanceOneBall(state: MatchState): { next: MatchState; event: BallEvent } {
  if (state.currentWickets >= 10) {
    return { next: state, event: { type: "dot", runsScored: 0, wicket: false, symbol: "." } };
  }

  const event = sampleBall(state.format, state.currentWickets);
  const legal = event.type !== "wide" && event.type !== "noball";

  // over = floor(balls/6) + (balls%6)/10, e.g. 14 overs 2 balls = 14.2
  let overInt = Math.floor(state.currentOver);
  let ballInOver = Math.round((state.currentOver - overInt) * 10);
  if (legal) {
    ballInOver += 1;
    if (ballInOver >= 6) {
      overInt += 1;
      ballInOver = 0;
    }
  }
  const nextOver = overInt + ballInOver / 10;

  const next: MatchState = {
    ...state,
    currentRuns: state.currentRuns + event.runsScored,
    currentWickets: state.currentWickets + (event.wicket ? 1 : 0),
    currentOver: nextOver
  };

  return { next, event };
}
