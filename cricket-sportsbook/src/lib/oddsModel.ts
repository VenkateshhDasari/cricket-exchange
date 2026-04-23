/**
 * Cricket odds model.
 *
 * Given the state of a T20/ODI match, returns fair (back, lay) decimal odds
 * for the match-winner market. Used to drive realistic odds updates from our
 * simulator and also from any upstream feed where only scores are available.
 *
 * This is a deliberately simple model — real books use much more nuanced
 * Duckworth-Lewis-style projections with wickets-in-hand curves. For a
 * coin-mode demo it reads as plausible.
 */

export type MatchState = {
  format: "T20" | "ODI" | "Test" | "T10" | "Hundred";
  /** Innings 1 complete score (when chasing), or current innings score */
  innings1Runs?: number;
  innings1Wickets?: number;
  /** Current batting innings */
  currentRuns: number;
  currentWickets: number;
  currentOver: number; // e.g. 14.2 means 14 overs 2 balls done
  /** True if the home team is currently batting */
  homeBatting: boolean;
  /** True when chasing a target (innings 2) */
  chasing: boolean;
};

const TOTAL_OVERS: Record<MatchState["format"], number> = {
  T20: 20,
  ODI: 50,
  Test: 90,
  T10: 10,
  Hundred: 16.4
};

/**
 * Fair win probability for the batting team.
 * - Uses required run rate vs current run rate for chases.
 * - Uses projected finish for first innings based on CRR + wickets-in-hand.
 */
export function impliedBattingWinProb(state: MatchState): number {
  const totalOvers = TOTAL_OVERS[state.format];
  const oversDone = state.currentOver;
  const ballsDone = Math.round(oversDone * 6);
  const totalBalls = Math.round(totalOvers * 6);
  const ballsLeft = Math.max(1, totalBalls - ballsDone);
  const wktsInHand = Math.max(0, 10 - state.currentWickets);

  if (state.chasing && state.innings1Runs != null) {
    const target = state.innings1Runs + 1;
    const runsNeeded = Math.max(0, target - state.currentRuns);
    if (runsNeeded === 0) return 0.99;
    if (wktsInHand === 0) return 0.01;
    if (ballsLeft === 0) return 0.01;

    const rrr = (runsNeeded / ballsLeft) * 6;
    const achievableRate = 6 + 1.2 * wktsInHand; // coarse; more wickets = more bravery

    // Map RRR vs achievable to a win probability with smooth logistic.
    const delta = (achievableRate - rrr) / 4;
    const p = 1 / (1 + Math.exp(-delta));
    return clamp(p, 0.02, 0.98);
  }

  // First innings — project final score based on CRR + expected-remaining rate,
  // then compare against format average.
  const crr = ballsDone > 0 ? (state.currentRuns * 6) / ballsDone : 6;
  const projRate = crr * (0.75 + 0.05 * wktsInHand); // deplete acceleration if wickets lost
  const projectedFinal = state.currentRuns + (projRate * ballsLeft) / 6;

  const parScore =
    state.format === "T20" ? 165 :
    state.format === "ODI" ? 260 :
    state.format === "Hundred" ? 145 :
    state.format === "T10" ? 100 : 350;

  const delta = (projectedFinal - parScore) / 30;
  const p = 1 / (1 + Math.exp(-delta));
  return clamp(p, 0.15, 0.85);
}

/**
 * Convert an implied probability into fair decimal back/lay odds with a
 * small book margin (spread).
 */
export function probToOdds(p: number, margin = 0.02): { back: number; lay: number } {
  const fair = 1 / p;
  const back = fair * (1 - margin / 2);
  const lay = fair * (1 + margin / 2);
  return { back: round2(Math.max(1.01, back)), lay: round2(Math.max(1.02, lay)) };
}

export function winnerMarketOdds(state: MatchState): {
  home: { back: number; lay: number };
  away: { back: number; lay: number };
} {
  const battingWinP = impliedBattingWinProb(state);
  const nonBattingWinP = 1 - battingWinP;
  const homeP = state.homeBatting ? battingWinP : nonBattingWinP;
  const awayP = 1 - homeP;
  return { home: probToOdds(homeP), away: probToOdds(awayP) };
}

/**
 * Session total (runs in N overs) — fair over/under line and odds.
 * Uses expected run rate from the ball onwards.
 */
export function sessionRunsOdds(
  state: MatchState,
  windowStart: number, // over
  windowEnd: number    // over
): { line: number; under: { back: number; lay: number }; over: { back: number; lay: number } } {
  const windowOvers = Math.max(1, windowEnd - windowStart);
  const wktsInHand = Math.max(0, 10 - state.currentWickets);
  const aggressionFactor = state.format === "T20" ? 1.25 : state.format === "ODI" ? 1.0 : 0.8;
  const baseRate = 7 + 0.15 * wktsInHand;
  const expectedRuns = baseRate * windowOvers * aggressionFactor;
  const line = Math.round(expectedRuns) + 0.5; // always half-value so no push
  // Roughly even odds around the line (modelled as 50/50 with small spread)
  return {
    line,
    under: probToOdds(0.5, 0.03),
    over: probToOdds(0.5, 0.03)
  };
}

function clamp(x: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, x));
}
function round2(x: number) {
  return Math.round(x * 100) / 100;
}
