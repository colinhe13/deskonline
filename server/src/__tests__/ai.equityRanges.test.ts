import { describe, it, expect, vi } from "vitest";

vi.mock("../config.js", () => ({
  config: { aiEquityDecisionIterations: 60 },
}));

import {
  VPIP_TIERS,
  rangeForOpponent,
  buildEquityHint,
} from "../ai/equityRanges.js";
import { parseRange } from "../ai/advice/range.js";
import { estimateEquity, mulberry32 } from "../ai/advice/equity.js";
import type { ProfileView, StatsDto } from "../ai/profiling/types.js";
import type { GameState, Card, Rank, Suit } from "../poker/types.js";

const card = (rank: Rank, suit: Suit): Card => ({ rank, suit });

function stats(vpip: number | null): StatsDto | null {
  if (vpip === null) return null;
  return {
    hands: 20,
    vpip,
    pfr: 10,
    threeBet: null,
    af: 1.5,
    foldToRaise: null,
    foldToCbet: null,
    wtsd: null,
  };
}

function profile(
  vpip: number | null,
  overrides: Partial<ProfileView> = {},
): ProfileView {
  return {
    userId: "u2",
    username: "h2",
    isAi: false,
    hands: 20,
    ready: true,
    stats: stats(vpip),
    note: null,
    ...overrides,
  };
}

function state(overrides: Partial<GameState> = {}): GameState {
  const base = {
    seatIndex: 0,
    chips: 100,
    bet: 0,
    totalBet: 0,
    folded: false,
    allIn: false,
    hasActed: false,
    cards: [] as Card[],
    isDealer: false,
    isSmallBlind: false,
    isBigBlind: false,
    cardsRevealed: false,
  };
  return {
    phase: "preflop",
    communityCards: [],
    pot: 3,
    sidePots: [],
    players: [
      {
        ...base,
        userId: "ai1",
        username: "AI_XiaoZhi",
        cards: [card("A", "hearts"), card("K", "diamonds")],
      },
      { ...base, userId: "u2", username: "h2", seatIndex: 1 },
    ],
    currentPlayerIndex: 0,
    dealerIndex: 0,
    smallBlind: 1,
    bigBlind: 2,
    currentBet: 0,
    minRaise: 2,
    handNumber: 1,
    actionLog: [],
    ...overrides,
  };
}

describe("VPIP tier table", () => {
  it("covers the full VPIP scale with strictly increasing widths", () => {
    expect(VPIP_TIERS).toHaveLength(5);
    expect(VPIP_TIERS.map((t) => t.maxVpip)).toEqual([
      18,
      28,
      38,
      48,
      Infinity,
    ]);
    // Each wider tier must parse to strictly more holdings than the previous.
    const parsed = VPIP_TIERS.map(
      (t) =>
        parseRange(
          t.patterns.map((p) => ({ pattern: p, weight: 1 })),
          [],
        ).length,
    );
    for (let i = 1; i < parsed.length; i++) {
      expect(parsed[i]).toBeGreaterThan(parsed[i - 1]);
    }
  });

  it("has every entry parseable by parseRange with no dead cards", () => {
    for (const tier of VPIP_TIERS) {
      const parsed = parseRange(
        tier.patterns.map((p) => ({ pattern: p, weight: 1 })),
        [],
      );
      expect(parsed).toHaveLength(tier.patterns.length);
      for (const holding of parsed) {
        expect(holding.combos.length).toBeGreaterThan(0);
      }
    }
  });

  it("tier combo counts approximate the tier VPIP width", () => {
    // combos: pairs ×6, suited ×4, offsuit ×12, out of 1326 total.
    const comboCount = (patterns: string[]) =>
      patterns.reduce((sum, p) => {
        if (p.length === 2) return sum + 6;
        return sum + (p.endsWith("s") ? 4 : 12);
      }, 0);
    const ratios = VPIP_TIERS.map((t) => comboCount(t.patterns) / 1326);
    expect(ratios[0]).toBeGreaterThan(0.1);
    expect(ratios[0]).toBeLessThan(0.2);
    expect(ratios[4]).toBeGreaterThan(0.5);
    for (let i = 1; i < ratios.length; i++) {
      expect(ratios[i]).toBeGreaterThan(ratios[i - 1]);
    }
  });
});

describe("rangeForOpponent", () => {
  it("maps VPIP to tiers at the 18/28/38/48 boundaries", () => {
    const patternsOf = (vpip: number) =>
      rangeForOpponent(profile(vpip)).map((p) => p.pattern);
    // Boundary semantics: vpip < maxVpip.
    expect(patternsOf(17)).toEqual(VPIP_TIERS[0].patterns);
    expect(patternsOf(18)).toEqual(VPIP_TIERS[1].patterns);
    expect(patternsOf(27)).toEqual(VPIP_TIERS[1].patterns);
    expect(patternsOf(28)).toEqual(VPIP_TIERS[2].patterns);
    expect(patternsOf(37)).toEqual(VPIP_TIERS[2].patterns);
    expect(patternsOf(38)).toEqual(VPIP_TIERS[3].patterns);
    expect(patternsOf(47)).toEqual(VPIP_TIERS[3].patterns);
    expect(patternsOf(48)).toEqual(VPIP_TIERS[4].patterns);
    expect(patternsOf(95)).toEqual(VPIP_TIERS[4].patterns);
  });

  it("returns an empty range without a usable sample", () => {
    expect(rangeForOpponent(undefined)).toEqual([]);
    expect(rangeForOpponent(profile(30, { ready: false }))).toEqual([]);
    expect(rangeForOpponent(profile(null))).toEqual([]);
  });
});

describe("estimateEquity wired to tier ranges", () => {
  it("runs deterministically under a pinned mulberry32 seed", () => {
    const holeCards = [card("A", "hearts"), card("K", "diamonds")];
    const holdings = parseRange(rangeForOpponent(profile(30)), holeCards);
    expect(holdings.length).toBeGreaterThan(0);
    const input = {
      holeCards,
      communityCards: [],
      opponents: [{ holdings }],
      iterations: 80,
      rng: mulberry32(42),
    };
    const first = estimateEquity(input);
    const second = estimateEquity({ ...input, rng: mulberry32(42) });
    expect(first).toEqual(second);
    expect(first.iterationsUsed).toBeGreaterThan(0);
    expect(first.equity).toBeGreaterThan(0);
    expect(first.equity).toBeLessThan(1);
  });
});

describe("buildEquityHint", () => {
  it("returns null when the AI has no hole cards", () => {
    const s = state();
    s.players[0].cards = [];
    expect(buildEquityHint(s, "ai1", [profile(30)])).toBeNull();
  });

  it("approximates preflop multiway with a single heads-up lane", () => {
    const s = state();
    s.players.push({
      ...s.players[1],
      userId: "u3",
      username: "h3",
      seatIndex: 2,
    });
    const hint = buildEquityHint(s, "ai1", [profile(30)]);
    expect(hint).not.toBeNull();
    expect(hint!.opponents).toBe(1);
    expect(hint!.basis).toBe("vpip-range");
  });

  it("uses every non-folded opponent postflop, including allin lanes", () => {
    const s = state({
      phase: "flop",
      communityCards: [
        card("Q", "spades"),
        card("7", "diamonds"),
        card("2", "clubs"),
      ],
    });
    s.players.push({
      ...s.players[1],
      userId: "u3",
      username: "h3",
      seatIndex: 2,
      allIn: true, // allin lanes stay in: they define the call decision
    });
    s.players.push({
      ...s.players[1],
      userId: "u4",
      username: "h4",
      seatIndex: 3,
      folded: true, // folded lanes are excluded
    });
    const hint = buildEquityHint(s, "ai1", [profile(30)]);
    expect(hint).not.toBeNull();
    expect(hint!.opponents).toBe(2);
  });

  it("keeps the equity anchor when facing a heads-up all-in postflop", () => {
    const s = state({
      phase: "river",
      communityCards: [
        card("Q", "spades"),
        card("7", "diamonds"),
        card("2", "clubs"),
        card("9", "hearts"),
        card("4", "clubs"),
      ],
    });
    s.players[1].allIn = true;
    const hint = buildEquityHint(s, "ai1", [profile(30)]);
    expect(hint).not.toBeNull();
    expect(hint!.opponents).toBe(1);
    expect(hint!.equityPct).toBeGreaterThan(0);
    expect(hint!.equityPct).toBeLessThan(100);
  });

  it("returns null when every opponent has folded postflop", () => {
    const s = state({
      phase: "flop",
      communityCards: [
        card("Q", "spades"),
        card("7", "diamonds"),
        card("2", "clubs"),
      ],
    });
    s.players[1].folded = true;
    expect(buildEquityHint(s, "ai1", [profile(30)])).toBeNull();
  });

  it("labels the basis uniform when no opponent has a ready profile", () => {
    const hint = buildEquityHint(state(), "ai1");
    expect(hint).not.toBeNull();
    expect(hint!.basis).toBe("uniform");
    expect(hint!.equityPct).toBeGreaterThan(0);
    expect(hint!.equityPct).toBeLessThan(100);
  });
});
