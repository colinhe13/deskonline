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

  it("targets the highest-bet raiser preflop in multiway pots", () => {
    const s = state();
    s.players.push({
      ...s.players[1],
      userId: "u3",
      username: "h3",
      seatIndex: 2,
      bet: 6,
    });
    s.players[1].bet = 0;
    s.currentBet = 6;
    s.actionLog = ["SB (h) posts 1", "BB (h) posts 2", "h3 raise 6"];
    // Only the non-raiser (u2) has a VPIP profile: uniform basis proves the
    // raiser u3 was targeted instead of blindly taking opponents[0].
    const hint = buildEquityHint(s, "ai1", [
      profile(40, { userId: "u2", username: "h2" }),
    ]);
    expect(hint).not.toBeNull();
    expect(hint!.opponents).toBe(1);
    expect(hint!.basis).toBe("uniform");
  });

  it("falls back to the first live opponent when nobody raised above the BB", () => {
    const s = state();
    s.players.push({
      ...s.players[1],
      userId: "u3",
      username: "h3",
      seatIndex: 2,
      bet: 0,
    });
    s.players[1].bet = 0;
    // u2 is opponents[0] and has a profile → vpip-range.
    expect(
      buildEquityHint(s, "ai1", [
        profile(40, { userId: "u2", username: "h2" }),
      ])!.basis,
    ).toBe("vpip-range");
    // Only the second opponent has a profile; without a raise the first live
    // opponent is still the anchor → uniform.
    expect(
      buildEquityHint(s, "ai1", [
        profile(40, { userId: "u3", username: "h3" }),
      ])!.basis,
    ).toBe("uniform");
  });

  it("tightens to the tightest tier after preflop 3-bet/4-bet aggression", () => {
    const build = (aggressiveCount: number) => {
      const s = state({ currentBet: 18, pot: 27 });
      s.players.push({
        ...s.players[1],
        userId: "u3",
        username: "h3",
        seatIndex: 2,
        bet: 18,
      });
      s.players[1].bet = 6;
      s.actionLog =
        aggressiveCount >= 2
          ? [
              "SB (h) posts 1",
              "BB (h) posts 2",
              "h2 raise 6",
              "h3 raise 18",
            ]
          : ["SB (h) posts 1", "BB (h) posts 2", "h3 raise 18"];
      return s;
    };
    const profiles = [
      profile(35, { userId: "u2", username: "h2" }),
      profile(35, { userId: "u3", username: "h3" }),
    ];
    const singleRaise = buildEquityHint(build(1), "ai1", profiles)!;
    expect(singleRaise.rangeTightened).toBeUndefined();
    expect(singleRaise.basis).toBe("vpip-range");

    const threeBet = buildEquityHint(build(2), "ai1", profiles)!;
    expect(threeBet.rangeTightened).toBe(true);
    expect(threeBet.basis).toBe("vpip-range");
  });

  it("clamps the opponent range on heavy turn/river bets", () => {
    const turnState = state({
      phase: "turn",
      communityCards: [
        card("K", "spades"),
        card("7", "diamonds"),
        card("2", "clubs"),
        card("9", "hearts"),
      ],
      pot: 40,
      currentBet: 14,
    });
    turnState.players[1].bet = 14;
    // 14 >= max(bb*2=4, pot*0.25=10) → heavy bet.
    const withProfile = buildEquityHint(turnState, "ai1", [profile(40)])!;
    expect(withProfile.rangeTightened).toBe(true);
    expect(withProfile.basis).toBe("vpip-range");
    // Without any profile: falls back to the ~24% tier instead of uniform.
    const noProfile = buildEquityHint(turnState, "ai1")!;
    expect(noProfile.rangeTightened).toBe(true);
    expect(noProfile.basis).toBe("vpip-range");

    // Small turn bet (below the heavy threshold) does not tighten.
    const small = state({
      phase: "turn",
      communityCards: turnState.communityCards,
      pot: 80,
      currentBet: 4,
    });
    small.players[1].bet = 4;
    const noTighten = buildEquityHint(small, "ai1", [profile(40)])!;
    expect(noTighten.rangeTightened).toBeUndefined();
    expect(noTighten.basis).toBe("vpip-range");
    expect(buildEquityHint(small, "ai1")!.basis).toBe("uniform");

    // Flop heavy bets are not tightened (turn/river rule only).
    const flopHeavy = state({
      phase: "flop",
      communityCards: turnState.communityCards.slice(0, 3),
      pot: 40,
      currentBet: 14,
    });
    flopHeavy.players[1].bet = 14;
    expect(
      buildEquityHint(flopHeavy, "ai1", [profile(40)])!.rangeTightened,
    ).toBeUndefined();
  });

  it("gives a medium hand less equity against the tightened range", () => {
    const seed = 4242;
    const hero = [card("Q", "hearts"), card("J", "diamonds")];
    const build = (currentBet: number, pot: number) => {
      const s = state({
        phase: "turn",
        communityCards: [
          card("K", "spades"),
          card("7", "diamonds"),
          card("2", "clubs"),
          card("9", "hearts"),
        ],
        pot,
        currentBet,
      });
      s.players[0].cards = hero;
      s.players[1].bet = currentBet;
      return s;
    };
    const spy = vi.spyOn(Math, "random");
    try {
      spy.mockImplementation(mulberry32(seed));
      const wide = buildEquityHint(build(4, 80), "ai1", [profile(40)])!;
      expect(wide.rangeTightened).toBeUndefined();
      spy.mockImplementation(mulberry32(seed));
      const tight = buildEquityHint(build(14, 40), "ai1", [profile(40)])!;
      expect(tight.rangeTightened).toBe(true);
      expect(tight.equityPct).toBeLessThan(wide.equityPct);
    } finally {
      spy.mockRestore();
    }
  });
});
