import type { Card, GameState, StructuredAction } from "../poker/types.js";
import { createDeck } from "../poker/deck.js";
import { cardKey, type ParsedHolding } from "./advice/range.js";
import { analyzeHand } from "./handAnalyzer.js";

type Street = StructuredAction["street"];
type Postflop = Exclude<Street, "preflop">;
const boardSize = { flop: 3, turn: 4, river: 5 };

export interface BettingLine {
  // 1 = open, 2 = 3-bet, 3+ = 4-bet or higher.
  preflopRaise: number;
  pressure: Map<Postflop, number>;
}

// The engine logs incremental amounts and cumulative street totals. A
// matching shove/pledge is a call, even if the UI displays it as "allin".
export function readBettingLines(state: GameState) {
  const lines = new Map<string, BettingLine>();
  const aggressors = new Map<GameState["phase"], string>();
  const highest = { preflop: state.bigBlind, flop: 0, turn: 0, river: 0 };
  let raises = 0;
  const actions = state.publicActions ?? [];
  let pot = state.pot - actions.reduce((sum, a) => sum + a.amount, 0);

  for (const a of actions) {
    const { userId, street, streetTotal, amount } = a;
    const potBefore = pot;
    pot += amount;
    if (!amount || a.action === "blind") continue;
    const line: BettingLine = lines.get(userId) ?? {
      preflopRaise: 0,
      pressure: new Map(),
    };
    lines.set(userId, line);
    const previous = highest[street];
    const raised = streetTotal > previous;
    if (raised) {
      highest[street] = streetTotal;
      aggressors.set(street, userId);
    }
    if (street === "preflop") {
      if (raised) line.preflopRaise = ++raises;
      continue;
    }

    // Relative sizing at the time of the action, before later calls inflate
    // the pot. Keep one strongest signal per street, then combine streets.
    const increase = Math.max(0, streetTotal - previous);
    const afterCall = Math.max(1, potBefore + amount - increase);
    const fraction = increase / afterCall;
    const pressure = raised
      ? Math.min(2, fraction + (previous ? 1 : 0.25))
      : Math.min(0.8, (2 * amount) / Math.max(1, potBefore));
    line.pressure.set(
      street,
      Math.max(pressure, line.pressure.get(street) ?? 0),
    );
  }

  // Older snapshots have no street totals. Only explicit raises are
  // unambiguous in their text log.
  if (!actions.length) {
    for (const entry of state.actionLog ?? []) {
      if (entry.startsWith("---")) break;
      const match = /^(.+) raise \d+$/.exec(entry);
      const p = match && state.players.find((v) => v.username === match[1]);
      if (p)
        lines.set(p.userId, { preflopRaise: ++raises, pressure: new Map() });
    }
  }
  return { lines, aggressors };
}

// Relative likelihoods, not calibrated hand probabilities. A big bet or
// multiple barrels discount air more than a small bet. Keep a bluff tail,
// and value a live draw on the street when it existed, even if it missed.
const strength = {
  air: 0.15,
  weak: 0.32,
  medium: 0.6,
  strong: 0.9,
  monster: 1,
};

export function makeRangeWeighter(board: Card[], deadCards: Card[]) {
  const scores = new Map<string, number>();
  let randomHands: ParsedHolding[] | undefined;
  function score(combo: [Card, Card], street: Postflop) {
    const key = street + cardKey(combo[0]) + cardKey(combo[1]);
    const cached = scores.get(key);
    if (cached !== undefined) return cached;
    const hand = analyzeHand(combo, board.slice(0, boardSize[street]))!;
    const draw = hand.draws?.some((d) => /同花听牌\(9|两头顺/.test(d));
    const value = Math.max(strength[hand.strengthTier], draw ? 0.75 : 0);
    scores.set(key, value);
    return value;
  }

  return (
    holdings: ParsedHolding[],
    line: BettingLine,
    aggressive: boolean,
  ) => {
    if (!holdings.length && !randomHands) {
      const dead = new Set(deadCards.map(cardKey));
      const deck = createDeck().filter((c) => !dead.has(cardKey(c)));
      const combos: [Card, Card][] = [];
      for (const [i, a] of deck.entries()) {
        for (let j = i + 1; j < deck.length; j++) combos.push([a, deck[j]]);
      }
      randomHands = [{ pattern: "*", weight: 1, combos }];
    }
    // Group equally weighted combos so the existing sampler still draws
    // proportionally to the number of live combinations after card removal.
    const groups = new Map<number, ParsedHolding>();
    for (const holding of holdings.length ? holdings : randomHands!) {
      for (const combo of holding.combos) {
        let likelihood = 1;
        for (const [street, pressure] of line.pressure) {
          likelihood *= score(combo, street) ** pressure;
        }
        const weight =
          holding.weight * Math.max(aggressive ? 0.2 : 0.05, likelihood);
        let group = groups.get(weight);
        if (!group) {
          group = { pattern: "*", weight, combos: [] };
          groups.set(weight, group);
        }
        group.combos.push(combo);
      }
    }
    return [...groups.values()];
  };
}
