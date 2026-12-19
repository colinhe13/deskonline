import { describe, expect, it, vi } from "vitest";
import { PokerEngine } from "../poker/engine.js";
import type { Card, GameState } from "../poker/types.js";
import { makeRangeWeighter, readBettingLines } from "../ai/bettingLine.js";
import { buildDecisionContext } from "../ai/prompt.js";
import { buildEquityHint } from "../ai/equityRanges.js";
import { mulberry32 } from "../ai/advice/equity.js";

const card = (rank: Card["rank"], suit: Card["suit"] = "clubs"): Card => ({
  rank,
  suit,
});
const board = [
  card("K"),
  card("7"),
  card("2", "hearts"),
  card("9", "diamonds"),
  card("4", "spades"),
];

function state(): GameState {
  const engine = new PokerEngine(
    ["hero", "bettor", "short"].map((userId, seatIndex) => ({
      userId,
      username: userId,
      seatIndex,
      chips: 100,
    })),
    1,
    2,
    0,
    () => {},
  );
  const s = engine.getState();
  s.phase = "river";
  s.communityCards = board;
  s.players[0].cards = [card("Q", "hearts"), card("Q", "spades")];
  return s;
}

describe("public betting lines", () => {
  it("uses street totals to distinguish raises from all-in and pledge calls", () => {
    const s = state();
    s.pot = 72;
    s.currentBet = 20;
    s.players[1].bet = 20;
    s.players[2].bet = 12;
    s.players[2].allIn = true;
    s.publicActions = [
      {
        street: "preflop",
        userId: "hero",
        action: "raise",
        amount: 8,
        streetTotal: 8,
      },
      {
        street: "preflop",
        userId: "short",
        action: "pledge",
        amount: 8,
        streetTotal: 8,
      },
      {
        street: "river",
        userId: "bettor",
        action: "bet",
        amount: 20,
        streetTotal: 20,
      },
      {
        street: "river",
        userId: "short",
        action: "allin",
        amount: 12,
        streetTotal: 12,
      },
    ];
    s.actionLog = [
      "hero raise 8",
      "short pledge thing (8)",
      "--- river ---",
      "bettor raise 20",
      "short allin 12",
    ];
    const { lines } = readBettingLines(s);
    expect(lines.get("short")?.preflopRaise).toBe(0);
    // Bet 20 into 40, unaffected by the short player's subsequent call.
    expect(lines.get("bettor")?.pressure.get("river")).toBe(0.75);
    expect(buildDecisionContext(s, "hero")).toMatchObject({
      initiative: true,
      facingBetFrom: { name: "bettor" },
    });
  });

  it("weights a draw on the flop it was played, not on the missed river", () => {
    const weight = makeRangeWeighter(board, board);
    const draw: [Card, Card] = [card("A"), card("J")];
    const air: [Card, Card] = [card("A", "spades"), card("J", "diamonds")];
    const holdings = [{ pattern: "AJ", weight: 1, combos: [draw, air] }];
    const flop = weight(
      holdings,
      { preflopRaise: 0, pressure: new Map([["flop", 1]]) },
      false,
    );
    const river = weight(
      holdings,
      { preflopRaise: 0, pressure: new Map([["river", 1]]) },
      false,
    );
    expect(flop[0].combos).toEqual([draw]);
    expect(flop[0].weight).toBeGreaterThan(flop[1].weight);
    expect(river).toHaveLength(1);
    expect(river[0].combos).toEqual([draw, air]);
  });

  it("discounts air as pressure increases without ruling out a bluff", () => {
    const weight = makeRangeWeighter(board, board);
    const air: [Card, Card] = [card("A", "spades"), card("J", "diamonds")];
    const set: [Card, Card] = [card("7", "spades"), card("7", "diamonds")];
    const holdings = [{ pattern: "test", weight: 1, combos: [air, set] }];
    const light = weight(
      holdings,
      { preflopRaise: 0, pressure: new Map([["flop", 0.5]]) },
      false,
    );
    const barrels = {
      preflopRaise: 0,
      pressure: new Map([
        ["flop", 0.5],
        ["turn", 1],
        ["river", 1],
      ] as const),
    };
    const heavy = weight(holdings, barrels, false);
    const loose = weight(holdings, barrels, true);
    expect(heavy[0].weight).toBeGreaterThan(0);
    expect(heavy[0].weight).toBeLessThan(light[0].weight);
    expect(heavy[0].weight).toBeLessThan(loose[0].weight);
    expect(heavy[1].weight).toBeGreaterThan(heavy[0].weight);
  });

  it("changes river equity with the same board and price after repeated aggression", () => {
    const s = state();
    s.players[2].folded = true;
    s.players[1].bet = s.currentBet = 40;
    s.pot = 120;
    const last = {
      street: "river",
      userId: "bettor",
      action: "bet",
      amount: 40,
      streetTotal: 40,
    } as const;
    const random = vi.spyOn(Math, "random").mockImplementation(mulberry32(42));
    try {
      s.publicActions = [last];
      const single = buildEquityHint(s, "hero")!;
      s.publicActions = [
        {
          street: "flop",
          userId: "bettor",
          action: "bet",
          amount: 10,
          streetTotal: 10,
        },
        {
          street: "flop",
          userId: "hero",
          action: "call",
          amount: 10,
          streetTotal: 10,
        },
        {
          street: "turn",
          userId: "bettor",
          action: "bet",
          amount: 20,
          streetTotal: 20,
        },
        {
          street: "turn",
          userId: "hero",
          action: "call",
          amount: 20,
          streetTotal: 20,
        },
        last,
      ];
      random.mockImplementation(mulberry32(42));
      const repeated = buildEquityHint(s, "hero")!;
      expect(repeated.basis).toBe("action-range");
      expect(repeated.equityPct).toBeLessThan(single.equityPct);
      s.players[1].cards = [card("7", "spades"), card("7", "diamonds")];
      random.mockImplementation(mulberry32(42));
      expect(buildEquityHint(s, "hero")).toEqual(repeated);
    } finally {
      random.mockRestore();
    }
  });
});
