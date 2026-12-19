import { describe, it, expect } from "vitest";
import {
  parseRange,
  sampleHolding,
  prepareHoldingSampler,
  cardKey,
} from "../ai/advice/range.js";
import {
  estimateEquity,
  equityPercent,
  mulberry32,
} from "../ai/advice/equity.js";
import type { Card } from "../poker/types.js";

const card = (rank: string, suit: string): Card =>
  ({ rank, suit }) as unknown as Card;

describe("parseRange", () => {
  it("expands pairs into 6 combos", () => {
    const parsed = parseRange([{ pattern: "TT", weight: 1 }], []);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].combos).toHaveLength(6);
  });

  it("expands suited classes into 4 combos and offsuit into 12", () => {
    expect(
      parseRange([{ pattern: "AKs", weight: 1 }], [])[0].combos,
    ).toHaveLength(4);
    expect(
      parseRange([{ pattern: "AKo", weight: 1 }], [])[0].combos,
    ).toHaveLength(12);
  });

  it("normalizes rank order and case (akS == AKs)", () => {
    const combos = parseRange([{ pattern: "kaS", weight: 1 }], [])[0].combos;
    expect(combos).toHaveLength(4);
    for (const [a, b] of combos) {
      expect(a.rank).toBe("A");
      expect(b.rank).toBe("K");
      expect(a.suit).toBe(b.suit);
    }
  });

  it("drops invalid patterns silently", () => {
    const parsed = parseRange(
      [
        { pattern: "XX", weight: 1 },
        { pattern: "A", weight: 1 },
        { pattern: "AKx", weight: 1 },
        { pattern: "1010", weight: 1 },
        { pattern: "AKs", weight: 1 },
      ],
      [],
    );
    expect(parsed.map((h) => h.pattern)).toEqual(["AKs"]);
  });

  it("dedupes repeated patterns and sanitizes weights", () => {
    const parsed = parseRange(
      [
        { pattern: "TT", weight: -3 },
        { pattern: "TT", weight: 2 },
      ],
      [],
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0].weight).toBe(1);
  });

  it("filters combos colliding with dead cards", () => {
    const dead = [card("A", "hearts"), card("K", "hearts")];
    const parsed = parseRange([{ pattern: "AKs", weight: 1 }], dead);
    expect(parsed[0].combos).toHaveLength(3);
    for (const [a, b] of parsed[0].combos) {
      expect(dead.some((d) => cardKey(d) === cardKey(a))).toBe(false);
      expect(dead.some((d) => cardKey(d) === cardKey(b))).toBe(false);
    }
  });

  it("drops a class fully blocked by dead cards", () => {
    const dead = [
      card("10", "hearts"),
      card("10", "diamonds"),
      card("10", "clubs"),
      card("10", "spades"),
    ];
    expect(parseRange([{ pattern: "TT", weight: 1 }], dead)).toHaveLength(0);
  });
});

describe("sampleHolding", () => {
  it("returns null when every combo is unavailable", () => {
    const parsed = parseRange([{ pattern: "TT", weight: 1 }], []);
    const unavailable = new Set(parsed[0].combos.flat().map(cardKey));
    expect(sampleHolding(parsed, unavailable, () => 0.5)).toBeNull();
  });

  it("respects weights deterministically", () => {
    const holdings = parseRange(
      [
        { pattern: "AA", weight: 1 },
        { pattern: "22", weight: 9 },
      ],
      [],
    );
    const pickLow = sampleHolding(holdings, new Set(), () => 0.01);
    const pickHigh = sampleHolding(holdings, new Set(), () => 0.9);
    expect(pickLow?.[0].rank).toBe("A");
    expect(pickHigh?.[0].rank).toBe("2");
  });

  it("weights classes by live combo count (AKo ~3x AKs)", () => {
    const holdings = parseRange(
      [
        { pattern: "AKs", weight: 1 },
        { pattern: "AKo", weight: 1 },
      ],
      [],
    );
    expect(holdings[0].combos).toHaveLength(4);
    expect(holdings[1].combos).toHaveLength(12);

    const rng = mulberry32(12345);
    let suited = 0;
    let offsuit = 0;
    for (let i = 0; i < 4000; i++) {
      const drawn = sampleHolding(holdings, new Set(), rng)!;
      if (drawn[0].suit === drawn[1].suit) suited++;
      else offsuit++;
    }
    // 12 vs 4 combos → ~75% / 25%, i.e. ~3:1.
    expect(offsuit / suited).toBeGreaterThan(2.4);
    expect(offsuit / suited).toBeLessThan(3.6);
    expect(offsuit / 4000).toBeGreaterThan(0.7);
  });

  it("shrinks a class share when dead cards block its combos", () => {
    const holdings = parseRange(
      [
        { pattern: "AA", weight: 1 },
        { pattern: "KK", weight: 1 },
      ],
      [],
    );
    const rng = mulberry32(99);
    let aces = 0;
    for (let i = 0; i < 2000; i++) {
      const drawn = sampleHolding(holdings, new Set(), rng)!;
      if (drawn[0].rank === "A") aces++;
    }
    // Even 6 vs 6 combos → ~50%.
    expect(aces / 2000).toBeGreaterThan(0.44);
    expect(aces / 2000).toBeLessThan(0.56);

    // Blocking one ace leaves AA with 3 combos vs KK's 6 → ~33%.
    const blocked = new Set([cardKey(card("A", "hearts"))]);
    const rng2 = mulberry32(99);
    let blockedAces = 0;
    for (let i = 0; i < 2000; i++) {
      const drawn = sampleHolding(holdings, blocked, rng2)!;
      if (drawn[0].rank === "A") blockedAces++;
    }
    expect(blockedAces / 2000).toBeGreaterThan(0.27);
    expect(blockedAces / 2000).toBeLessThan(0.4);
  });
});

describe("prepareHoldingSampler", () => {
  it("samples by live combo weight and falls back on repeated blockers", () => {
    const holdings = parseRange(
      [
        { pattern: "AA", weight: 2 },
        { pattern: "KK", weight: 1 },
      ],
      [],
    );
    const draw = prepareHoldingSampler(holdings);
    const unavailable = new Set(["A:hearts"]);
    const rng = mulberry32(19);
    let aces = 0;
    for (let i = 0; i < 3000; i++) {
      const cards = draw(unavailable, rng)!;
      if (cards[0].rank === "A") aces++;
      expect(cards.map(cardKey)).not.toContain("A:hearts");
    }
    // Three remaining AA combos at double weight and six KK combos.
    expect(aces).toBeGreaterThan(1350);
    expect(aces).toBeLessThan(1650);
    const blocked = new Set(holdings[0].combos.flat().map(cardKey));
    expect(draw(blocked, () => 0)?.[0].rank).toBe("K");
    expect(
      draw(
        new Set(holdings.flatMap((h) => h.combos.flat().map(cardKey))),
        () => 0,
      ),
    ).toBeNull();
  });
});

describe("estimateEquity", () => {
  it("is deterministic under a fixed seed", () => {
    const input = () => ({
      holeCards: [card("A", "spades"), card("A", "hearts")],
      communityCards: [],
      opponents: [
        {
          holdings: parseRange(
            [{ pattern: "TT", weight: 1 }],
            [card("A", "spades"), card("A", "hearts")],
          ),
        },
      ],
      iterations: 200,
    });
    const a = estimateEquity({ ...input(), rng: mulberry32(42) });
    const b = estimateEquity({ ...input(), rng: mulberry32(42) });
    expect(a).toEqual(b);
  });

  it("gives AA roughly 80% against TT", () => {
    const hero = [card("A", "spades"), card("A", "hearts")];
    const result = estimateEquity({
      holeCards: hero,
      communityCards: [],
      opponents: [
        { holdings: parseRange([{ pattern: "TT", weight: 1 }], hero) },
      ],
      iterations: 400,
      rng: mulberry32(7),
    });
    expect(result.iterationsUsed).toBeGreaterThan(300);
    expect(result.equity).toBeGreaterThan(0.7);
    expect(result.equity).toBeLessThan(0.9);
  });

  it("reports full equity for the nuts on the river", () => {
    const hero = [card("A", "spades"), card("K", "spades")];
    const board = [
      card("Q", "spades"),
      card("J", "spades"),
      card("10", "spades"),
    ];
    const result = estimateEquity({
      holeCards: hero,
      communityCards: board,
      opponents: [
        {
          holdings: parseRange(
            [{ pattern: "22", weight: 1 }],
            [...hero, ...board],
          ),
        },
      ],
      iterations: 100,
      rng: mulberry32(3),
    });
    expect(result.equity).toBe(1);
  });

  it("falls back to random hands when ranges parse empty", () => {
    const hero = [card("A", "spades"), card("A", "hearts")];
    const result = estimateEquity({
      holeCards: hero,
      communityCards: [],
      opponents: [{ holdings: [] }],
      iterations: 200,
      rng: mulberry32(5),
    });
    expect(result.iterationsUsed).toBeGreaterThan(0);
    expect(result.equity).toBeGreaterThan(0.5);
    expect(result.equity).toBeLessThan(1);
  });

  it("splits multiway ties only if no later opponent wins outright", () => {
    const input = {
      holeCards: [card("2", "hearts"), card("3", "clubs")],
      communityCards: [
        card("5", "clubs"),
        card("6", "hearts"),
        card("7", "spades"),
        card("8", "clubs"),
        card("9", "diamonds"),
      ],
      iterations: 1,
      rng: mulberry32(42),
    };
    const opponent = (pattern: string) => ({
      holdings: parseRange([{ pattern, weight: 1 }], []),
    });
    const split = [opponent("AA"), opponent("KK")];
    expect(estimateEquity({ ...input, opponents: split }).equity).toBe(1 / 3);
    expect(
      estimateEquity({ ...input, opponents: [...split, opponent("TT")] })
        .equity,
    ).toBe(0);
  });

  it("returns equity 1 with no opponents left", () => {
    const result = estimateEquity({
      holeCards: [card("2", "spades"), card("7", "hearts")],
      communityCards: [],
      opponents: [],
    });
    expect(result).toEqual({ equity: 1, iterationsUsed: 0 });
  });

  it("draws a runout without replacement even under a constant RNG", () => {
    // Constant rng 0: the buggy implementation pushed the same remaining[0]
    // card five times, giving a five-of-a-kind hole board → hero 22 always
    // lost to AK's four-of-a-kind 2s. With swap-and-pop the runout is five
    // distinct cards and hero's trip 2s beat AK's two pair.
    const hero = [card("2", "clubs"), card("2", "diamonds")];
    const result = estimateEquity({
      holeCards: hero,
      communityCards: [],
      opponents: [
        { holdings: parseRange([{ pattern: "AKo", weight: 1 }], hero) },
      ],
      iterations: 50,
      rng: () => 0,
    });
    expect(result.iterationsUsed).toBe(50);
    expect(result.equity).toBe(1);
  });

  it("runs 200 iterations cleanly on a short deck", () => {
    const hero = [card("A", "spades"), card("A", "hearts")];
    const board = [
      card("K", "spades"),
      card("Q", "diamonds"),
      card("J", "clubs"),
      card("9", "hearts"),
    ];
    const result = estimateEquity({
      holeCards: hero,
      communityCards: board,
      opponents: [
        { holdings: parseRange([{ pattern: "TT", weight: 1 }], hero) },
        { holdings: [] },
      ],
      iterations: 200,
      rng: mulberry32(2024),
    });
    expect(result.iterationsUsed).toBe(200);
    expect(result.equity).toBeGreaterThanOrEqual(0);
    expect(result.equity).toBeLessThanOrEqual(1);
  });
});

describe("equityPercent", () => {
  it("converts a share into a one-decimal percentage", () => {
    expect(equityPercent(0.6666)).toBe(66.7);
    expect(equityPercent(1.4)).toBe(100);
    expect(equityPercent(-0.2)).toBe(0);
  });
});
