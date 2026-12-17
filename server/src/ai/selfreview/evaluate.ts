import { Card, StructuredAction } from "../../poker/types.js";
import { analyzeHand } from "../handAnalyzer.js";
import type { HandRecord } from "../profiling/types.js";

export type BluffOutcome = "success" | "caught";
export type CbetOutcome = "success" | "failed";

export interface HandSelfEvaluation {
  userId: string;
  handNumber: number;
  bluff?: BluffOutcome;
  cbet?: CbetOutcome;
}

const POSTFLOP_STREETS = new Set<StructuredAction["street"]>([
  "flop",
  "turn",
  "river",
]);

function isAggressive(action: StructuredAction["action"]): boolean {
  return action === "raise" || action === "allin";
}

function hasPostflopAggression(
  actions: StructuredAction[],
  userId: string,
): boolean {
  return actions.some(
    (a) =>
      a.userId === userId &&
      POSTFLOP_STREETS.has(a.street) &&
      isAggressive(a.action),
  );
}

// A hand counts as a bluff attempt only when the AI showed postflop
// aggression while holding air or a weak hand (deterministic hand analysis) —
// top pair, overpairs and middle pairs are value bets, never bluffs. Winning
// without showdown = success; showing down the weak hand and losing = caught.
export function evaluateHandForUser(
  record: HandRecord,
  userId: string,
  holeCards: Card[],
  communityCards: Card[],
): HandSelfEvaluation {
  const out: HandSelfEvaluation = { userId, handNumber: record.handNumber };

  const isWinner = record.winners.some((w) => w.userId === userId);
  const atShowdown = record.showdownParticipantIds.includes(userId);

  // A hand that ended preflop has no flop aggression; require the flop to
  // actually be dealt before evaluating strength.
  if (
    hasPostflopAggression(record.actions, userId) &&
    holeCards.length === 2 &&
    communityCards.length >= 3
  ) {
    const analysis = analyzeHand(holeCards, communityCards);
    const isWeak =
      analysis !== null &&
      (analysis.strengthTier === "air" || analysis.strengthTier === "weak");
    if (isWeak) {
      if (isWinner && !atShowdown) out.bluff = "success";
      else if (atShowdown && !isWinner) out.bluff = "caught";
    }
  }

  // c-bet definition: the last preflop aggressor makes the first flop
  // aggressive action. A donk bet or limped bet by anyone else is not a c-bet.
  let preflopAggressor: string | null = null;
  for (const a of record.actions) {
    if (a.street === "preflop" && isAggressive(a.action)) {
      preflopAggressor = a.userId;
    }
  }
  const firstFlopAggression = record.actions.find(
    (a) => a.street === "flop" && isAggressive(a.action),
  );
  if (
    preflopAggressor === userId &&
    firstFlopAggression?.userId === userId
  ) {
    out.cbet = isWinner ? "success" : "failed";
  }

  return out;
}
