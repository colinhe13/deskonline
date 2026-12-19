import { describe, expect, it } from "vitest";
import { PokerEngine } from "../poker/engine.js";
import type { Card } from "../poker/types.js";
import { projectCall } from "../ai/callPots.js";
import { buildDecisionContext, deriveBettingMath } from "../ai/prompt.js";
import { buildEquityHint } from "../ai/equityRanges.js";
import { estimateEquity, mulberry32 } from "../ai/advice/equity.js";
import { parseRange } from "../ai/advice/range.js";

const card = (rank: Card["rank"], suit: Card["suit"] = "hearts"): Card => ({
  rank,
  suit,
});

// Force a board split to compare each projected return with actual settlement
// without knowing the real opponents' hole cards.
function river(ledger: [number, number, number][]) {
  const engine = new PokerEngine(
    ledger.map(([, , chips], i) => ({
      userId: String(i),
      username: "p" + i,
      seatIndex: i,
      chips,
    })),
    500,
    1000,
    0,
    () => {},
  );
  const s = engine.getState();
  s.phase = "river";
  s.communityCards = [card("A"), card("K"), card("Q"), card("J"), card("10")];
  s.players.forEach((p, i) => {
    [p.totalBet, p.bet] = ledger[i];
    p.allIn = p.chips === 0;
    p.hasActed = i !== 0;
    const rank = (["2", "3", "4", "5"] as const)[i];
    p.cards = [card(rank, "clubs"), card(rank, "spades")];
  });
  s.currentBet = Math.max(...s.players.map((p) => p.bet));
  s.pot = s.players.reduce((sum, p) => sum + p.totalBet, 0);
  return { s, engine };
}

describe("AI call valuation", () => {
  it("prices the three layers of hand 9 without changing engine state", () => {
    const { s, engine } = river([
      [53000, 0, 100000],
      [50000, 0, 0],
      [53000, 0, 0],
      [114500, 61500, 0],
    ]);
    const before = structuredClone(s);
    const hint = buildEquityHint(s, "0")!;
    expect(hint.call).toMatchObject({
      scenario: "showdown",
      pots: [
        { amount: 200000, opponents: 3, expectedReturn: 50000 },
        { amount: 9000, opponents: 2, expectedReturn: 3000 },
        { amount: 123000, opponents: 1, expectedReturn: 61500 },
      ],
      expectedReturn: 114500,
      netEV: 53000,
      refund: 0,
    });
    expect(s).toEqual(before);
    expect(engine.handleAction("0", "call")).toBe(true);
    expect(s.settlement?.winners.find((p) => p.userId === "0")?.amount).toBe(
      hint.call!.expectedReturn,
    );
  });

  it("caps every deeper contribution and retains folded dead money", () => {
    const { s, engine } = river([
      [10, 0, 20],
      [110, 100, 0],
      [110, 100, 0],
      [11, 1, 100],
    ]);
    s.players[3].folded = true;
    const math = deriveBettingMath(s, "0");
    expect(math.effectivePot).toBe(81);
    expect(math.requiredEquity).toBeCloseTo(20 / 101);
    const hint = buildEquityHint(s, "0")!;
    // 101 / 3 = 33, engine awards the odd two chips to first winner.
    expect(hint.call?.pots).toMatchObject([
      { amount: 101, expectedReturn: 35 },
    ]);
    expect(hint.call?.netEV).toBe(15);
    const ctx = buildDecisionContext(s, "0", undefined, null, undefined, hint);
    expect(ctx).toMatchObject({
      pot: 241,
      effectivePot: 81,
      toCall: 20,
      requiredEquityPct: 20,
    });
    expect(engine.handleAction("0", "allin", 20)).toBe(true);
    expect(s.settlement?.winners.find((p) => p.userId === "0")?.amount).toBe(
      35,
    );
  });

  it("gives the odd chip to the first tied winner even if hero acts last", () => {
    const { s } = river([
      [11, 1, 0],
      [10, 0, 20],
      [1, 0, 10],
    ]);
    s.players[0].hasActed = true;
    s.players[1].hasActed = false;
    s.players[2].folded = true;
    s.currentPlayerIndex = 1;
    expect(buildEquityHint(s, "1")?.call).toMatchObject({
      pots: [{ amount: 23, expectedReturn: 11 }],
      netEV: 10,
    });
  });

  it("returns an unmatched overshove to its owner and never includes it in EV", () => {
    const { s } = river([
      [10, 0, 20],
      [110, 100, 0],
    ]);
    expect(projectCall(s, s.players[0]).effectivePot).toBe(40);
    expect(buildEquityHint(s, "0")?.call).toMatchObject({
      pots: [{ amount: 60, expectedReturn: 30 }],
      refund: 0,
      netEV: 10,
    });
  });

  it("does not promise final EV when opponents can still bet", () => {
    const { s } = river([
      [10, 0, 100],
      [20, 10, 100],
    ]);
    s.phase = "turn";
    s.communityCards.pop();
    expect(buildEquityHint(s, "0")?.call?.scenario).toBe("checkdown");
    expect(buildEquityHint(s, "0")?.call).not.toHaveProperty("netEV");
    s.players[1].hasActed = false;
    expect(buildEquityHint(s, "0")?.call).toBeUndefined();
    s.currentBet = 0;
    expect(buildEquityHint(s, "0")?.call).toBeUndefined();
  });

  it("can lose the main pot and win the side pot on the same runout", () => {
    const result = estimateEquity({
      holeCards: [card("K"), card("K", "clubs")],
      communityCards: [
        card("2"),
        card("5", "clubs"),
        card("7", "diamonds"),
        card("9", "clubs"),
        card("J", "spades"),
      ],
      opponents: ["AA", "QQ"].map((pattern) => ({
        holdings: parseRange([{ pattern, weight: 1 }], []),
      })),
      pots: [
        { amount: 60, eligible: [0, "hero", 1] },
        { amount: 80, eligible: ["hero", 1] },
      ],
      iterations: 20,
      rng: mulberry32(42),
    });
    expect(result.equity).toBe(0);
    expect(result.pots).toEqual([
      { equity: 0, expectedReturn: 0 },
      { equity: 1, expectedReturn: 80 },
    ]);
  });
});
