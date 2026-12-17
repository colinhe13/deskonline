import { GameState, Card } from "../poker/types.js";
import { config } from "../config.js";
import { estimateEquity, equityPercent } from "./advice/equity.js";
import { parseRange, type HoldingPattern } from "./advice/range.js";
import type { ProfileView } from "./profiling/types.js";

export interface EquityHint {
  equityPct: number;
  basis: "vpip-range" | "uniform";
  opponents: number;
  // True when the opponent range was auto-tightened because of preflop
  // 3-bet/4-bet aggression or a heavy multi-street postflop bet.
  rangeTightened?: boolean;
}

// Static preflop ranges keyed by observed VPIP. Cumulative: each tier lists
// every holding of that width. Sized so combo count ≈ VPIP% of the 1326
// preflop combos (pairs 6, suited 4, offsuit 12).
export const VPIP_TIERS: { maxVpip: number; patterns: string[] }[] = [
  {
    // ~14.6% (194 combos)
    maxVpip: 18,
    patterns: [
      "66",
      "77",
      "88",
      "99",
      "TT",
      "JJ",
      "QQ",
      "KK",
      "AA",
      "ATs",
      "AJs",
      "AQs",
      "AKs",
      "A9s",
      "A8s",
      "A7s",
      "A6s",
      "A5s",
      "A4s",
      "A3s",
      "A2s",
      "KQs",
      "KJs",
      "QJs",
      "JTs",
      "T9s",
      "AKo",
      "AQo",
      "AJo",
      "ATo",
      "KJo",
      "KTo",
    ],
  },
  {
    // ~23.7% (314 combos)
    maxVpip: 28,
    patterns: [
      "66",
      "77",
      "88",
      "99",
      "TT",
      "JJ",
      "QQ",
      "KK",
      "AA",
      "55",
      "44",
      "ATs",
      "AJs",
      "AQs",
      "AKs",
      "A9s",
      "A8s",
      "A7s",
      "A6s",
      "A5s",
      "A4s",
      "A3s",
      "A2s",
      "KQs",
      "KJs",
      "KTs",
      "K9s",
      "QJs",
      "QTs",
      "Q9s",
      "JTs",
      "J9s",
      "T9s",
      "T8s",
      "98s",
      "97s",
      "AKo",
      "AQo",
      "AJo",
      "ATo",
      "A9o",
      "A8o",
      "KQo",
      "KJo",
      "KTo",
      "QJo",
      "QTo",
      "JTo",
    ],
  },
  {
    // ~32.4% (430 combos)
    maxVpip: 38,
    patterns: [
      "22",
      "33",
      "44",
      "55",
      "66",
      "77",
      "88",
      "99",
      "TT",
      "JJ",
      "QQ",
      "KK",
      "AA",
      "ATs",
      "AJs",
      "AQs",
      "AKs",
      "A9s",
      "A8s",
      "A7s",
      "A6s",
      "A5s",
      "A4s",
      "A3s",
      "A2s",
      "KQs",
      "KJs",
      "KTs",
      "K9s",
      "QJs",
      "QTs",
      "Q9s",
      "JTs",
      "J9s",
      "J8s",
      "T9s",
      "T8s",
      "98s",
      "97s",
      "87s",
      "86s",
      "76s",
      "75s",
      "65s",
      "AKo",
      "AQo",
      "AJo",
      "ATo",
      "A9o",
      "A8o",
      "A7o",
      "A6o",
      "A5o",
      "A4o",
      "A3o",
      "A2o",
      "KQo",
      "KJo",
      "KTo",
      "K9o",
      "QJo",
      "QTo",
      "JTo",
    ],
  },
  {
    // ~42.7% (566 combos)
    maxVpip: 48,
    patterns: [
      "22",
      "33",
      "44",
      "55",
      "66",
      "77",
      "88",
      "99",
      "TT",
      "JJ",
      "QQ",
      "KK",
      "AA",
      "ATs",
      "AJs",
      "AQs",
      "AKs",
      "A9s",
      "A8s",
      "A7s",
      "A6s",
      "A5s",
      "A4s",
      "A3s",
      "A2s",
      "KQs",
      "KJs",
      "KTs",
      "K9s",
      "QJs",
      "QTs",
      "Q9s",
      "JTs",
      "J9s",
      "J8s",
      "T9s",
      "T8s",
      "T7s",
      "98s",
      "97s",
      "96s",
      "87s",
      "86s",
      "76s",
      "75s",
      "65s",
      "64s",
      "63s",
      "54s",
      "53s",
      "43s",
      "AKo",
      "AQo",
      "AJo",
      "ATo",
      "A9o",
      "A8o",
      "A7o",
      "A6o",
      "A5o",
      "A4o",
      "A3o",
      "A2o",
      "KQo",
      "KJo",
      "KTo",
      "K9o",
      "K8o",
      "QJo",
      "QTo",
      "Q9o",
      "Q8o",
      "JTo",
      "J9o",
      "J8o",
      "T9o",
      "T8o",
      "98o",
      "97o",
    ],
  },
  {
    // ~56.9% (754 combos): everything above plus the remaining suited
    // holdings and the widest offsuit bottom.
    maxVpip: Number.POSITIVE_INFINITY,
    patterns: [
      "22",
      "33",
      "44",
      "55",
      "66",
      "77",
      "88",
      "99",
      "TT",
      "JJ",
      "QQ",
      "KK",
      "AA",
      "AKs",
      "AQs",
      "AJs",
      "ATs",
      "A9s",
      "A8s",
      "A7s",
      "A6s",
      "A5s",
      "A4s",
      "A3s",
      "A2s",
      "KQs",
      "KJs",
      "KTs",
      "K9s",
      "K8s",
      "K7s",
      "K6s",
      "K5s",
      "K4s",
      "K3s",
      "K2s",
      "QJs",
      "QTs",
      "Q9s",
      "Q8s",
      "Q7s",
      "Q6s",
      "Q5s",
      "Q4s",
      "Q3s",
      "Q2s",
      "JTs",
      "J9s",
      "J8s",
      "J7s",
      "J6s",
      "J5s",
      "J4s",
      "J3s",
      "J2s",
      "T9s",
      "T8s",
      "T7s",
      "T6s",
      "T5s",
      "T4s",
      "T3s",
      "T2s",
      "98s",
      "97s",
      "96s",
      "95s",
      "94s",
      "93s",
      "92s",
      "87s",
      "86s",
      "85s",
      "84s",
      "83s",
      "82s",
      "76s",
      "75s",
      "74s",
      "73s",
      "72s",
      "65s",
      "64s",
      "63s",
      "62s",
      "54s",
      "53s",
      "52s",
      "43s",
      "42s",
      "32s",
      "AKo",
      "AQo",
      "AJo",
      "ATo",
      "A9o",
      "A8o",
      "A7o",
      "A6o",
      "A5o",
      "A4o",
      "A3o",
      "A2o",
      "KQo",
      "KJo",
      "KTo",
      "K9o",
      "K8o",
      "K7o",
      "K6o",
      "K5o",
      "QJo",
      "QTo",
      "Q9o",
      "Q8o",
      "JTo",
      "J9o",
      "J8o",
      "T9o",
      "T8o",
      "98o",
      "97o",
    ],
  },
];

// VPIP-tier range for one observed opponent; empty when there is no usable
// sample (equity.ts then falls back to uniform random holdings).
export function rangeForOpponent(
  profile: ProfileView | undefined,
): HoldingPattern[] {
  const vpip = profile?.ready ? (profile.stats?.vpip ?? null) : null;
  if (vpip === null) return [];
  return patternsForTierIndex(tierIndexForVpip(vpip));
}

function tierIndexForVpip(vpip: number): number {
  const idx = VPIP_TIERS.findIndex((t) => vpip < t.maxVpip);
  return idx >= 0 ? idx : VPIP_TIERS.length - 1;
}

function patternsForTierIndex(index: number): HoldingPattern[] {
  const tier = VPIP_TIERS[Math.max(0, Math.min(index, VPIP_TIERS.length - 1))];
  return tier.patterns.map((pattern) => ({ pattern, weight: 1 }));
}

// Monte-Carlo equity anchor for the decision context. Preflop uses a
// heads-up approximation against the actual raiser (highest live bet above
// the big blind) and falls back to the first live opponent; postflop runs one
// lane per non-folded opponent — all-in opponents stay in, since equity
// against their range is exactly what a call/shove decision needs. Ranges
// stay VPIP-tier approximations — an anchor, not an exact read — and are
// tightened against confirmed aggression (preflop 3-bet/4-bet, turn/river
// heavy bets).
export function buildEquityHint(
  state: GameState,
  userId: string,
  profiles?: ProfileView[],
): EquityHint | null {
  const me = state.players.find((p) => p.userId === userId);
  if (!me || me.cards.length !== 2) return null;

  const preflop = state.communityCards.length === 0;
  let opponents = state.players.filter((p) => p.userId !== userId && !p.folded);
  if (preflop && opponents.length > 0) {
    // Target the actual raiser (highest live bet above the BB), not blindly
    // opponents[0].
    let top = opponents[0];
    for (const p of opponents) {
      if (p.bet > top.bet) top = p;
    }
    opponents = top.bet > state.bigBlind ? [top] : [opponents[0]];
  }
  if (opponents.length === 0) return null;

  // Count preflop aggressive actions (before the first street marker).
  const logEntries = state.actionLog ?? [];
  const firstStreetIdx = logEntries.findIndex((line) => line.startsWith("---"));
  const preflopLog =
    firstStreetIdx >= 0 ? logEntries.slice(0, firstStreetIdx) : logEntries;
  const preflopAggressions = preflopLog.filter((line) =>
    /\b(?:raise|allin|pledge)\b/.test(line),
  ).length;
  const heavyPostflopBet =
    (state.phase === "turn" || state.phase === "river") &&
    state.currentBet > 0 &&
    state.currentBet >= Math.max(state.bigBlind * 2, state.pot * 0.25);

  const deadCards: Card[] = [...me.cards, ...state.communityCards];
  const byUser = new Map((profiles ?? []).map((p) => [p.userId, p]));

  let usedVpip = false;
  let rangeTightened = false;
  const eqOpponents = opponents.map((opp) => {
    const profile = byUser.get(opp.userId);
    const observedVpip = profile?.ready ? (profile.stats?.vpip ?? null) : null;
    let patterns: HoldingPattern[];

    const preflopAggressorTighten =
      preflop && preflopAggressions >= 2 && opp.bet > state.bigBlind;
    const postflopHeavyBetTighten =
      heavyPostflopBet && opp.bet === state.currentBet;

    if (preflopAggressorTighten) {
      // Confirmed 3-bet/4-bet: force the tightest VPIP tier.
      patterns = patternsForTierIndex(0);
      usedVpip = true;
      rangeTightened = true;
    } else if (postflopHeavyBetTighten) {
      // Heavy turn/river bet: clamp effective VPIP to 22% (no profile -> 25,
      // also clamped to 22%).
      const capped = Math.min(observedVpip ?? 25, 22);
      patterns = patternsForTierIndex(tierIndexForVpip(capped));
      usedVpip = true;
      rangeTightened = true;
    } else {
      patterns = rangeForOpponent(profile);
      if (patterns.length > 0) usedVpip = true;
    }
    return { holdings: parseRange(patterns, deadCards) };
  });

  const result = estimateEquity({
    holeCards: me.cards,
    communityCards: state.communityCards,
    opponents: eqOpponents,
    iterations: config.aiEquityDecisionIterations,
  });
  if (result.iterationsUsed === 0) return null;

  return {
    equityPct: equityPercent(result.equity),
    basis: usedVpip ? "vpip-range" : "uniform",
    opponents: opponents.length,
    ...(rangeTightened ? { rangeTightened: true } : {}),
  };
}
