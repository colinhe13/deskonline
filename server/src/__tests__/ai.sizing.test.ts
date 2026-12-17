import { describe, it, expect } from "vitest";
import {
  computeSizing,
  resolveSizing,
  snapAmount,
  minRaiseCommit,
  isSizingToken,
  type SizingContext,
} from "../ai/sizing.js";

// Blinds 1/2 baseline.
function ctx(over: Partial<SizingContext> = {}): SizingContext {
  return {
    phase: "flop",
    pot: 27,
    bigBlind: 2,
    currentBet: 0,
    playerBet: 0,
    chips: 500,
    minRaise: 2,
    ...over,
  };
}

describe("computeSizing postflop (pot fractions)", () => {
  it("computes the 5 tiers rounded down to whole BBs", () => {
    const options = computeSizing(ctx());
    expect(options.map((o) => [o.token, o.kind, o.amount])).toEqual([
      ["1/3", "raise", 8],
      ["1/2", "raise", 12],
      ["2/3", "raise", 18],
      ["pot", "raise", 26],
      ["1.5x", "raise", 40],
    ]);
  });

  it("rejects preflop tokens in postflop context", () => {
    expect(resolveSizing("2.5x", ctx())).toBeNull();
    expect(resolveSizing("3x", ctx())).toBeNull();
  });
});

describe("computeSizing preflop (current-bet multipliers)", () => {
  it("unopened pot: multipliers of the BB are open sizes", () => {
    const options = computeSizing(ctx({ phase: "preflop", currentBet: 2 }));
    expect(options.map((o) => [o.token, o.amount])).toEqual([
      ["2.5x", 5],
      ["3x", 6],
      ["4x", 8],
    ]);
  });

  it("SB facing the BB subtracts the posted blind", () => {
    const options = computeSizing(
      ctx({ phase: "preflop", currentBet: 2, playerBet: 1 }),
    );
    expect(options.map((o) => [o.token, o.amount])).toEqual([
      ["2.5x", 4],
      ["3x", 5],
      ["4x", 7],
    ]);
  });

  it("facing a 3BB open: multipliers are standard 3-bet sizes", () => {
    // Open to 6 (increment 4): min re-raise total is 10 = 5BB.
    const options = computeSizing(
      ctx({ phase: "preflop", pot: 9, currentBet: 6, minRaise: 4 }),
    );
    expect(options.map((o) => [o.token, o.amount])).toEqual([
      ["2.5x", 15],
      ["3x", 18],
      ["4x", 24],
    ]);
  });

  it("facing a 3-bet: multipliers recurse into 4-bet territory", () => {
    const options = computeSizing(
      ctx({ phase: "preflop", pot: 24, currentBet: 15, minRaise: 9 }),
    );
    expect(options.map((o) => [o.token, o.amount])).toEqual([
      ["2.5x", 38],
      ["3x", 45],
      ["4x", 60],
    ]);
  });

  it("rejects postflop tokens in preflop context", () => {
    expect(
      resolveSizing("pot", ctx({ phase: "preflop", currentBet: 2 })),
    ).toBeNull();
  });
});

describe("legality collapse", () => {
  it("sizes raises facing a bet with toCall + (pot + toCall) * fraction", () => {
    // Facing a 10 bet (increment 10) into a 24 pot: potAfterCall = 34.
    // 1/3: 10 + 11.33 = 21.33 -> 20 (min re-raise), 1/2: 27 -> 26,
    // 2/3: 32.67 -> 32, pot: 44, 1.5x: 61 -> 60.
    const options = computeSizing(
      ctx({ pot: 24, currentBet: 10, minRaise: 10 }),
    );
    expect(options.map((o) => [o.token, o.amount])).toEqual([
      ["1/3", 20],
      ["1/2", 26],
      ["2/3", 32],
      ["pot", 44],
      ["1.5x", 60],
    ]);
  });

  it("dedups tiers collapsing to the same amount, keeping the smallest tier", () => {
    // Tiny pot: 1/3, 1/2 and 2/3 all collapse to the 1BB minimum.
    const options = computeSizing(ctx({ pot: 4 }));
    expect(options.map((o) => [o.token, o.amount])).toEqual([
      ["1/3", 2],
      ["pot", 4],
      ["1.5x", 6],
    ]);
  });

  it("collapses tiers at or above 75% of the stack into allin", () => {
    // chips=100: 2/3 tier commits 100 (>=75) -> allin; 1/2 commits 74 -> raise.
    const options = computeSizing(ctx({ pot: 150, chips: 100 }));
    const twoThirds = options.find((o) => o.token === "2/3");
    const half = options.find((o) => o.token === "1/2");
    expect(half).toEqual({ token: "1/2", kind: "raise", amount: 74 });
    expect(twoThirds).toEqual({ token: "2/3", kind: "allin", amount: 100 });
  });

  it("dedups multiple tiers collapsing to the same allin", () => {
    // Short stack: every tier exceeds 75% of the stack.
    const options = computeSizing(ctx({ pot: 100, chips: 30 }));
    expect(options).toEqual([{ token: "1/3", kind: "allin", amount: 30 }]);
  });

  it("caps the minimum raise commit at the remaining stack", () => {
    const c = ctx({ pot: 30, currentBet: 10, minRaise: 10, chips: 15 });
    expect(minRaiseCommit(c)).toBe(15);
    const option = resolveSizing("1/3", c);
    expect(option).toEqual({ token: "1/3", kind: "allin", amount: 15 });
  });
});

describe("snapAmount (legacy amount compatibility)", () => {
  it("snaps to the nearest tier", () => {
    expect(snapAmount(19, ctx())?.token).toBe("2/3");
    expect(snapAmount(1000, ctx())?.token).toBe("1.5x");
    expect(snapAmount(1, ctx())?.token).toBe("1/3");
  });

  it("falls back to the smallest tier for missing or bad amounts", () => {
    expect(snapAmount(undefined, ctx())?.token).toBe("1/3");
    expect(snapAmount(Number.NaN, ctx())?.token).toBe("1/3");
  });

  it("snaps to allin when the whole ladder collapsed", () => {
    const option = snapAmount(50, ctx({ pot: 100, chips: 30 }));
    expect(option).toEqual({ token: "1/3", kind: "allin", amount: 30 });
  });
});

describe("token validation", () => {
  it("accepts exactly the ladder tokens", () => {
    for (const token of [
      "1/3",
      "1/2",
      "2/3",
      "pot",
      "1.5x",
      "2.5x",
      "3x",
      "4x",
    ]) {
      expect(isSizingToken(token)).toBe(true);
    }
    expect(isSizingToken("banana")).toBe(false);
    expect(isSizingToken(42)).toBe(false);
    expect(isSizingToken(undefined)).toBe(false);
  });
});
