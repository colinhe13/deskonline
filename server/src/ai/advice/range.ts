import type { Card, Rank, Suit } from "../../poker/types.js";

export type Rng = () => number;

const SUITS: Suit[] = ["hearts", "diamonds", "clubs", "spades"];
const RANK_ORDER: Rank[] = [
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
  "A",
];

const RANK_BY_LETTER = new Map<string, Rank>(
  RANK_ORDER.map((r) => [r === "10" ? "T" : r, r]),
);

export interface HoldingPattern {
  pattern: string;
  weight: number;
}

// One parsed range entry: the class pattern plus every concrete two-card
// combo that survives dead-card filtering.
export interface ParsedHolding {
  pattern: string;
  weight: number;
  combos: [Card, Card][];
}

export function cardKey(card: Card): string {
  return `${card.rank}:${card.suit}`;
}

function parseRank(token: string): Rank | null {
  return RANK_BY_LETTER.get(token.toUpperCase()) ?? null;
}

// Expands one pattern into concrete combos. Grammar: pair "TT" (2 chars),
// suited "AKs", offsuit "AKo" (case-insensitive). Returns null otherwise.
function expandPattern(pattern: string): [Card, Card][] | null {
  if (pattern.length === 2) {
    const r1 = parseRank(pattern[0]);
    const r2 = parseRank(pattern[1]);
    if (!r1 || !r2 || r1 !== r2) return null;
    const combos: [Card, Card][] = [];
    for (let i = 0; i < SUITS.length; i++) {
      for (let j = i + 1; j < SUITS.length; j++) {
        combos.push([
          { rank: r1, suit: SUITS[i] },
          { rank: r1, suit: SUITS[j] },
        ]);
      }
    }
    return combos;
  }

  if (pattern.length !== 3) return null;
  const r1 = parseRank(pattern[0]);
  const r2 = parseRank(pattern[1]);
  const kind = pattern[2].toLowerCase();
  if (!r1 || !r2 || r1 === r2 || (kind !== "s" && kind !== "o")) return null;

  const combos: [Card, Card][] = [];
  const high = RANK_ORDER.indexOf(r1) >= RANK_ORDER.indexOf(r2) ? r1 : r2;
  const low = high === r1 ? r2 : r1;
  for (const s1 of SUITS) {
    for (const s2 of SUITS) {
      if (kind === "s" && s1 !== s2) continue;
      if (kind === "o" && s1 === s2) continue;
      combos.push([
        { rank: high, suit: s1 },
        { rank: low, suit: s2 },
      ]);
    }
  }
  return combos;
}

// Parses an LLM-emitted range. Invalid patterns are dropped silently;
// combos colliding with dead cards (hero hole cards + board) are filtered.
export function parseRange(
  holdings: HoldingPattern[],
  deadCards: Card[],
): ParsedHolding[] {
  const dead = new Set(deadCards.map(cardKey));
  const seen = new Set<string>();
  const result: ParsedHolding[] = [];
  for (const h of holdings) {
    const pattern = h.pattern.trim();
    if (!pattern || seen.has(pattern)) continue;
    const weight = Number.isFinite(h.weight) && h.weight > 0 ? h.weight : 1;
    const combos = expandPattern(pattern)?.filter(
      ([a, b]) => !dead.has(cardKey(a)) && !dead.has(cardKey(b)),
    );
    if (!combos || combos.length === 0) continue;
    seen.add(pattern);
    result.push({ pattern, weight, combos });
  }
  return result;
}

// Weighted pick over holdings that still have at least one combo available
// against the current unavailable-card set. Null when nothing can be drawn.
export function sampleHolding(
  holdings: ParsedHolding[],
  unavailable: ReadonlySet<string>,
  rng: Rng,
): [Card, Card] | null {
  const viable: { options: [Card, Card][]; weight: number }[] = [];
  for (const h of holdings) {
    const options = h.combos.filter(
      ([a, b]) => !unavailable.has(cardKey(a)) && !unavailable.has(cardKey(b)),
    );
    if (options.length === 0) continue;
    // Weight by remaining live combo count, so AKo (12 combos) is drawn ~3x
    // as often as AKs (4 combos) and blocked combos shrink their class share.
    viable.push({ options, weight: h.weight * options.length });
  }
  if (viable.length === 0) return null;
  const total = viable.reduce((sum, entry) => sum + entry.weight, 0);
  let target = rng() * total;
  for (const entry of viable) {
    target -= entry.weight;
    if (target <= 0) {
      return entry.options[Math.floor(rng() * entry.options.length)];
    }
  }
  const last = viable[viable.length - 1];
  return last.options[Math.floor(rng() * last.options.length)];
}

// Draw repeatedly from the same weighted range without filtering every
// combo on each iteration. Rejecting blocked combos preserves their relative
// live weights. Fall back to exact filtering for heavily blocked ranges.
export function prepareHoldingSampler(holdings: ParsedHolding[]) {
  const total = holdings.reduce(
    (sum, h) => sum + h.weight * h.combos.length,
    0,
  );
  return (unavailable: ReadonlySet<string>, rng: Rng) => {
    for (let attempt = 0; attempt < 6; attempt++) {
      let target = rng() * total;
      for (const h of holdings) {
        target -= h.weight * h.combos.length;
        if (target > 0 || !h.combos.length) continue;
        const combo = h.combos[Math.floor(rng() * h.combos.length)];
        if (
          !unavailable.has(cardKey(combo[0])) &&
          !unavailable.has(cardKey(combo[1]))
        ) {
          return combo;
        }
        break;
      }
    }
    return sampleHolding(holdings, unavailable, rng);
  };
}
