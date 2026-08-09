import { describe, it, expect } from "vitest";
import { parseRange, sampleHolding, cardKey } from "../ai/advice/range.js";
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

  it("returns equity 1 with no opponents left", () => {
    const result = estimateEquity({
      holeCards: [card("2", "spades"), card("7", "hearts")],
      communityCards: [],
      opponents: [],
    });
    expect(result).toEqual({ equity: 1, iterationsUsed: 0 });
  });
});

describe("equityPercent", () => {
  it("converts a share into a one-decimal percentage", () => {
    expect(equityPercent(0.6666)).toBe(66.7);
    expect(equityPercent(1.4)).toBe(100);
    expect(equityPercent(-0.2)).toBe(0);
  });
});
