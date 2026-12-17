import type { Card } from "../../poker/types.js";
import { createDeck } from "../../poker/deck.js";
import { evaluateHand, compareHands } from "../../poker/evaluator.js";
import {
  cardKey,
  sampleHolding,
  type ParsedHolding,
  type Rng,
} from "./range.js";

export interface EquityOpponent {
  holdings: ParsedHolding[];
}

export interface EquityInput {
  holeCards: Card[];
  communityCards: Card[];
  opponents: EquityOpponent[];
  iterations?: number;
  rng?: Rng;
}

export interface EquityResult {
  equity: number;
  iterationsUsed: number;
}

// Deterministic 32-bit PRNG so tests can pin the draw sequence.
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Monte-Carlo equity of hero's hand against per-opponent ranges. Ranges that
// parsed empty fall back to uniform random hands from the remaining deck.
// Iterations where an opponent cannot be dealt are redrawn (bounded), then
// dropped and reported via iterationsUsed.
export function estimateEquity(input: EquityInput): EquityResult {
  const iterations = input.iterations ?? 500;
  const rng = input.rng ?? Math.random;
  const board = [...input.communityCards];
  const toDeal = 5 - board.length;

  if (toDeal < 0 || input.holeCards.length !== 2) {
    return { equity: 0, iterationsUsed: 0 };
  }
  if (input.opponents.length === 0) {
    return { equity: 1, iterationsUsed: 0 };
  }

  const baseDead = new Set([...input.holeCards, ...board].map(cardKey));
  const deck = createDeck().filter((c) => !baseDead.has(cardKey(c)));

  let winShare = 0;
  let used = 0;

  for (let i = 0; i < iterations; i++) {
    const unavailable = new Set(baseDead);
    const oppCards: [Card, Card][] = [];
    let failed = false;

    for (const opp of input.opponents) {
      let drawn: [Card, Card] | null = null;
      if (opp.holdings.length > 0) {
        drawn = sampleHolding(opp.holdings, unavailable, rng);
      } else {
        // Uniform fallback: draw two distinct cards from what remains.
        const avail = deck.filter((c) => !unavailable.has(cardKey(c)));
        if (avail.length >= 2) {
          const first = avail[Math.floor(rng() * avail.length)];
          unavailable.add(cardKey(first));
          const rest = avail.filter((c) => c !== first);
          drawn = [first, rest[Math.floor(rng() * rest.length)]];
        }
      }
      if (!drawn) {
        failed = true;
        break;
      }
      unavailable.add(cardKey(drawn[0]));
      unavailable.add(cardKey(drawn[1]));
      oppCards.push(drawn);
    }
    if (failed) continue;

    const remaining = deck.filter((c) => !unavailable.has(cardKey(c)));
    if (remaining.length < toDeal) continue;
    const runout = board.slice();
    for (let k = 0; k < toDeal; k++) {
      const pickIdx = Math.floor(rng() * remaining.length);
      const picked = remaining[pickIdx];
      // swap-and-pop: draw without replacement in O(1) so a runout can never
      // contain the same card twice.
      remaining[pickIdx] = remaining[remaining.length - 1];
      remaining.pop();
      runout.push(picked);
      unavailable.add(cardKey(picked));
    }

    const hero = evaluateHand([...input.holeCards, ...runout]);
    let best = 0;
    for (const [a, b] of oppCards) {
      best = Math.max(
        best,
        compareHands(evaluateHand([a, b, ...runout]), hero),
      );
    }
    if (best < 0) {
      winShare += 1;
    } else if (best === 0) {
      let tiers = 1;
      for (const [a, b] of oppCards) {
        if (compareHands(evaluateHand([a, b, ...runout]), hero) === 0) tiers++;
      }
      winShare += 1 / tiers;
    }
    used++;
  }

  return { equity: used > 0 ? winShare / used : 0, iterationsUsed: used };
}

// Sanity guard for callers that display the number: equity is a 0..1 share.
export function equityPercent(equity: number): number {
  return Math.round(Math.min(Math.max(equity, 0), 1) * 1000) / 10;
}

// Pot odds: the equity share a call needs to break even. Shared by the
// advice module and the AI decision context so both use one formula.
export function computePotOdds(pot: number, toCall: number) {
  if (toCall <= 0) return null;
  return { toCall, requiredEquity: toCall / (pot + toCall) };
}
