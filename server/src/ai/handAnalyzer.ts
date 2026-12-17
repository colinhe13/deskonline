import type { Card, Rank, Suit } from "../poker/types.js";
import { HandRank } from "../poker/types.js";
import { evaluateHand, compareHands } from "../poker/evaluator.js";
import { rankValue } from "../poker/deck.js";

export type StrengthTier = "monster" | "strong" | "medium" | "weak" | "air";
export type PreflopTier =
  | "premium"
  | "strong"
  | "playable"
  | "speculative"
  | "trash";

export interface BoardTextureAnalysis {
  wetness: "dry" | "medium" | "wet";
  suitedness: "rainbow" | "two-tone" | "monotone" | "four-flush";
  paired: boolean;
  straightDanger: "none" | "possible" | "four-straight";
  highCard: Rank;
}

export interface HandAnalysis {
  street: "preflop" | "postflop";
  // 翻前字段
  handNotation?: string;
  preflopTier?: PreflopTier;
  // 翻后字段
  madeHand?: string;
  handRank?: HandRank;
  strengthTier: StrengthTier;
  // 仅 flop/turn
  draws?: string[];
  boardTexture?: BoardTextureAnalysis;
  blockers?: string[];
  summary: string;
}

const PREMIUM = new Set([
  "AA",
  "KK",
  "QQ",
  "JJ",
  "AKs",
  "AKo",
]);
const STRONG = new Set([
  "TT",
  "99",
  "AQs",
  "AJs",
  "ATs",
  "KQs",
  "AQo",
]);
const PLAYABLE = new Set([
  "88",
  "77",
  "66",
  "55",
  "A9s",
  "A8s",
  "A7s",
  "A6s",
  "A5s",
  "A4s",
  "A3s",
  "A2s",
  "KJs",
  "KTs",
  "QJs",
  "QTs",
  "JTs",
  "T9s",
  "98s",
  "87s",
  "76s",
  "AJo",
  "ATo",
  "KQo",
  "KJo",
]);
const SPECULATIVE = new Set([
  "44",
  "33",
  "22",
  "K9s",
  "K8s",
  "K7s",
  "K6s",
  "K5s",
  "K4s",
  "K3s",
  "K2s",
  "Q9s",
  "Q8s",
  "Q7s",
  "Q6s",
  "J9s",
  "J8s",
  "T8s",
  "97s",
  "86s",
  "75s",
  "65s",
  "54s",
  "A9o",
  "A8o",
  "A7o",
  "A6o",
  "A5o",
  "A4o",
  "A3o",
  "A2o",
  "KTo",
  "QJo",
  "QTo",
  "JTo",
]);

function rankLetter(rank: Rank): string {
  return rank === "10" ? "T" : rank;
}

function classifyPreflop(notation: string): PreflopTier {
  if (PREMIUM.has(notation)) return "premium";
  if (STRONG.has(notation)) return "strong";
  if (PLAYABLE.has(notation)) return "playable";
  if (SPECULATIVE.has(notation)) return "speculative";
  return "trash";
}

const PREFLOP_TIER_TO_STRENGTH: Record<PreflopTier, StrengthTier> = {
  premium: "monster",
  strong: "strong",
  playable: "medium",
  speculative: "weak",
  trash: "air",
};

const PREFLOP_TIER_LABEL: Record<PreflopTier, string> = {
  premium: "顶级牌",
  strong: "强牌",
  playable: "可玩牌",
  speculative: "投机牌",
  trash: "边缘/垃圾牌",
};

function analyzePreflop(holeCards: Card[]): HandAnalysis {
  const [a, b] = holeCards;
  const va = rankValue(a.rank);
  const vb = rankValue(b.rank);
  const hi = va >= vb ? a : b;
  const lo = va >= vb ? b : a;
  const r1 = rankLetter(hi.rank);
  const r2 = rankLetter(lo.rank);
  let handNotation: string;
  if (hi.rank === lo.rank) {
    handNotation = `${r1}${r2}`;
  } else if (hi.suit === lo.suit) {
    handNotation = `${r1}${r2}s`;
  } else {
    handNotation = `${r1}${r2}o`;
  }
  const preflopTier = classifyPreflop(handNotation);
  const strengthTier = PREFLOP_TIER_TO_STRENGTH[preflopTier];
  return {
    street: "preflop",
    handNotation,
    preflopTier,
    strengthTier,
    summary: `翻前${PREFLOP_TIER_LABEL[preflopTier]} ${handNotation}`,
  };
}

const SUITS: Suit[] = ["hearts", "diamonds", "clubs", "spades"];

function suitCountsOf(cards: Card[]): Record<Suit, number> {
  const counts: Record<Suit, number> = {
    hearts: 0,
    diamonds: 0,
    clubs: 0,
    spades: 0,
  };
  for (const c of cards) counts[c.suit]++;
  return counts;
}

function straightHigh(values: number[]): number {
  const unique = [...new Set(values)].sort((a, b) => b - a);
  if (unique.length < 5) return 0;
  for (let i = 0; i <= unique.length - 5; i++) {
    if (unique[i] - unique[i + 4] === 4) return unique[i];
  }
  // Wheel A-2-3-4-5
  if (
    unique.includes(14) &&
    unique.includes(2) &&
    unique.includes(3) &&
    unique.includes(4) &&
    unique.includes(5)
  ) {
    return 5;
  }
  return 0;
}

function analyzeBoardTexture(communityCards: Card[]): BoardTextureAnalysis {
  const suitCounts = suitCountsOf(communityCards);
  const maxSuit = Math.max(...SUITS.map((s) => suitCounts[s]));
  let suitedness: BoardTextureAnalysis["suitedness"];
  if (maxSuit >= 4) suitedness = "four-flush";
  else if (maxSuit === 3) suitedness = "monotone";
  else if (maxSuit === 2) suitedness = "two-tone";
  else suitedness = "rainbow";

  const boardValues = communityCards.map((c) => rankValue(c.rank));
  const paired = new Set(boardValues).size < boardValues.length;

  const boardRankSet = new Set<number>(boardValues);
  if (boardRankSet.has(14)) boardRankSet.add(1); // wheel low ace
  let maxInWindow = 0;
  for (let v = 1; v <= 10; v++) {
    let count = 0;
    for (let w = v; w <= v + 4; w++) {
      if (boardRankSet.has(w)) count++;
    }
    if (count > maxInWindow) maxInWindow = count;
  }
  const straightDanger: BoardTextureAnalysis["straightDanger"] =
    maxInWindow >= 4
      ? "four-straight"
      : maxInWindow === 3
        ? "possible"
        : "none";

  let wetness: BoardTextureAnalysis["wetness"];
  if (
    suitedness === "four-flush" ||
    suitedness === "monotone" ||
    straightDanger === "four-straight" ||
    (suitedness === "two-tone" && straightDanger === "possible")
  ) {
    wetness = "wet";
  } else if (suitedness === "rainbow" && straightDanger === "none") {
    wetness = "dry";
  } else {
    wetness = "medium";
  }

  let highCard = communityCards[0].rank;
  let highVal = rankValue(highCard);
  for (const c of communityCards) {
    const v = rankValue(c.rank);
    if (v > highVal) {
      highVal = v;
      highCard = c.rank;
    }
  }

  return { wetness, suitedness, paired, straightDanger, highCard };
}

function boardFlushSuit(communityCards: Card[]): Suit | null {
  if (communityCards.length < 5) return null;
  const counts = suitCountsOf(communityCards);
  for (const s of SUITS) {
    if (counts[s] >= 5) return s;
  }
  return null;
}

function detectDraws(
  holeCards: Card[],
  communityCards: Card[],
  evalRank: HandRank,
): string[] {
  const draws: string[] = [];
  const all = [...holeCards, ...communityCards];

  // Flush draw
  let hasFourFlushDraw = false;
  if (evalRank < HandRank.Flush) {
    const counts = suitCountsOf(all);
    for (const s of SUITS) {
      if (counts[s] !== 4) continue;
      if (!holeCards.some((c) => c.suit === s)) continue;
      hasFourFlushDraw = true;
      const heroHasAce = holeCards.some((c) => c.suit === s && c.rank === "A");
      const boardHasAce = communityCards.some(
        (c) => c.suit === s && c.rank === "A",
      );
      const heroHasKing = holeCards.some((c) => c.suit === s && c.rank === "K");
      if (heroHasAce || (boardHasAce && heroHasKing)) {
        draws.push("坚果同花听牌(9 outs)");
      } else {
        draws.push("同花听牌(9 outs)");
      }
      break;
    }
  }

  // Straight draw
  if (evalRank < HandRank.Straight) {
    const holeVals = holeCards.map((c) => rankValue(c.rank));
    const boardVals = communityCards.map((c) => rankValue(c.rank));
    let outRanks = 0;
    for (let v = 2; v <= 14; v++) {
      const heroVals = [...holeVals, ...boardVals, v];
      const heroHigh = straightHigh(heroVals);
      if (heroHigh === 0) continue;
      const boardHigh = straightHigh([...boardVals, v]);
      // Only count ranks that make hero a straight the board can't make alone
      // at the same or a higher rank.
      if (boardHigh >= heroHigh) continue;
      outRanks++;
    }
    if (outRanks >= 2) {
      draws.push("两头顺听牌(8 outs)");
    } else if (outRanks === 1) {
      draws.push("卡顺听牌(4 outs)");
    }
  }

  // Backdoor flush draw (flop only, only without a made 4-card flush draw)
  if (communityCards.length === 3 && !hasFourFlushDraw) {
    const counts = suitCountsOf(all);
    for (const s of SUITS) {
      if (counts[s] !== 3) continue;
      const heroSuitCards = holeCards.filter((c) => c.suit === s);
      if (
        heroSuitCards.length >= 2 ||
        (heroSuitCards.length >= 1 &&
          heroSuitCards.some((c) => c.rank === "A" || c.rank === "K"))
      ) {
        draws.push("后门同花听牌");
        break;
      }
    }
  }

  return draws;
}

function detectBlockers(
  holeCards: Card[],
  communityCards: Card[],
  boardTexture: BoardTextureAnalysis,
  evalRank: HandRank,
): string[] {
  const blockers: string[] = [];

  // Nut flush blocker: board has >= 2 of a suit and hero holds that suit's A
  // without having made a flush.
  if (boardTexture.suitedness !== "rainbow" && evalRank < HandRank.Flush) {
    const boardCounts = suitCountsOf(communityCards);
    for (const s of SUITS) {
      if (boardCounts[s] < 2) continue;
      if (holeCards.some((c) => c.suit === s && c.rank === "A")) {
        blockers.push("阻断坚果同花(手持该花色A)");
        break;
      }
    }
  }

  // Straight blocker: board has a live straight draw and hero holds a rank
  // that completes a board straight (removing combos from opponents).
  if (boardTexture.straightDanger !== "none" && blockers.length < 2) {
    const boardVals = communityCards.map((c) => rankValue(c.rank));
    const holeVals = holeCards.map((c) => rankValue(c.rank));
    for (const hv of holeVals) {
      if (boardVals.includes(hv)) continue;
      if (straightHigh([...boardVals, hv]) > 0) {
        const blockerCard = holeCards.find((c) => rankValue(c.rank) === hv);
        blockers.push(`阻断顺子(手持${rankLetter(blockerCard!.rank)})`);
        break;
      }
    }
  }

  return blockers.slice(0, 2);
}

function analyzePostflop(
  holeCards: Card[],
  communityCards: Card[],
): HandAnalysis {
  const allCards = [...holeCards, ...communityCards];
  const evalRes = evaluateHand(allCards);
  const boardTexture = analyzeBoardTexture(communityCards);

  const h0 = rankValue(holeCards[0].rank);
  const h1 = rankValue(holeCards[1].rank);
  const holePair = h0 === h1;
  const boardVals = communityCards.map((c) => rankValue(c.rank));
  const uniqBoard = [...new Set(boardVals)].sort((a, b) => b - a);
  const maxBoard = uniqBoard[0] ?? 0;
  const boardEval =
    communityCards.length === 5 ? evaluateHand(communityCards) : null;

  let madeHand = "";
  let strengthTier: StrengthTier = "air";

  switch (evalRes.rank) {
    case HandRank.RoyalFlush: {
      madeHand = "皇家同花顺";
      strengthTier = "monster";
      break;
    }
    case HandRank.StraightFlush: {
      madeHand = `同花顺(高牌${rankLetter(
        rankOfValue(evalRes.kickers[0]),
      )})`;
      strengthTier = "monster";
      break;
    }
    case HandRank.FourOfAKind: {
      madeHand = `四条(${rankLetter(rankOfValue(evalRes.kickers[0]))})`;
      strengthTier = "monster";
      break;
    }
    case HandRank.FullHouse: {
      madeHand = `葫芦(${rankLetter(
        rankOfValue(evalRes.kickers[0]),
      )}满${rankLetter(rankOfValue(evalRes.kickers[1]))})`;
      strengthTier = "monster";
      break;
    }
    case HandRank.Flush: {
      const counts = suitCountsOf(allCards);
      const suit: Suit =
        SUITS.find((s) => counts[s] >= 5) ?? evalRes.bestCards[0].suit;
      const heroSuitCards = holeCards.filter((c) => c.suit === suit);
      const boardHasFiveSuited = boardFlushSuit(communityCards) === suit;
      if (heroSuitCards.length === 0) {
        madeHand = "公共牌同花(未改善)";
        strengthTier = "air";
      } else if (
        boardEval &&
        boardEval.rank === HandRank.Flush &&
        compareHands(evalRes, boardEval) <= 0
      ) {
        madeHand = "公共牌同花(未改善)";
        strengthTier = "air";
      } else if (heroSuitCards.some((c) => c.rank === "A")) {
        madeHand = "坚果同花";
        strengthTier = "monster";
      } else if (
        boardTexture.suitedness === "four-flush" &&
        !boardHasFiveSuited
      ) {
        const topHeroVal = Math.max(
          ...heroSuitCards.map((c) => rankValue(c.rank)),
        );
        madeHand = "同花";
        strengthTier = topHeroVal >= 12 ? "strong" : "medium";
      } else {
        madeHand = "同花";
        strengthTier = "strong";
      }
      break;
    }
    case HandRank.Straight: {
      if (
        boardEval &&
        boardEval.rank >= HandRank.Straight &&
        compareHands(evalRes, boardEval) <= 0
      ) {
        madeHand = "仅公共牌顺子(平分/弱)";
        strengthTier = "weak";
      } else if (
        boardTexture.suitedness === "four-flush" ||
        boardTexture.paired
      ) {
        madeHand = "顺子";
        strengthTier = "medium";
      } else {
        madeHand = "顺子";
        strengthTier = "strong";
      }
      break;
    }
    case HandRank.ThreeOfAKind: {
      const tripVal = evalRes.kickers[0];
      const letter = rankLetter(rankOfValue(tripVal));
      const holeMatches = [h0, h1].filter((v) => v === tripVal).length;
      if (holePair && h0 === tripVal) {
        madeHand = `暗三(${letter}${letter}${letter})`;
        strengthTier =
          boardTexture.suitedness === "four-flush" ? "strong" : "monster";
      } else if (holeMatches >= 1) {
        madeHand = `明三(${letter}${letter}${letter})`;
        strengthTier = "strong";
      } else {
        madeHand = "公共牌三条(高牌踢脚)";
        strengthTier = "weak";
      }
      break;
    }
    case HandRank.TwoPair: {
      const boardCounts = new Map<number, number>();
      for (const v of boardVals) {
        boardCounts.set(v, (boardCounts.get(v) ?? 0) + 1);
      }
      const boardPairRanks = [...boardCounts.entries()]
        .filter(([, count]) => count >= 2)
        .map(([value]) => value)
        .sort((a, b) => b - a);
      const heroPairsBoard =
        !holePair && (boardCounts.has(h0) || boardCounts.has(h1));
      const boardOnlyTwoPair =
        boardPairRanks.length >= 2 &&
        !heroPairsBoard &&
        !(holePair && h0 > boardPairRanks[1]);
      if (boardOnlyTwoPair) {
        madeHand = "仅公共牌两对(高牌踢脚)";
        strengthTier = "air";
      } else if (
        !holePair &&
        boardVals.includes(h0) &&
        boardVals.includes(h1)
      ) {
        madeHand = "两对(双底牌命中)";
        strengthTier = "strong";
      } else {
        madeHand = "两对(含公对)";
        strengthTier = holePair && h0 < maxBoard ? "medium" : "strong";
      }
      break;
    }
    case HandRank.OnePair: {
      const pairVal = evalRes.kickers[0];
      if (h0 !== pairVal && h1 !== pairVal) {
        madeHand = "仅公共牌公对(手牌未成对)";
        strengthTier = "air";
      } else if (holePair && h0 === pairVal) {
        const letter = rankLetter(rankOfValue(pairVal));
        if (pairVal > maxBoard) {
          madeHand = `超对(${letter}${letter})`;
          strengthTier = "strong";
        } else if (pairVal > (uniqBoard[1] ?? 0)) {
          madeHand = `次顶对(${letter}${letter})`;
          strengthTier = "medium";
        } else {
          madeHand = `弱口袋对(${letter}${letter})`;
          strengthTier = "weak";
        }
      } else {
        const kickerVal = h0 === pairVal ? h1 : h0;
        if (pairVal === uniqBoard[0]) {
          if (kickerVal >= 11) {
            madeHand = "顶对好踢脚";
            strengthTier = "strong";
          } else {
            madeHand = "顶对弱踢脚";
            strengthTier = "medium";
          }
        } else if (pairVal === uniqBoard[1]) {
          madeHand = "中对(第二对)";
          strengthTier = "medium";
        } else {
          madeHand = "底对/弱对";
          strengthTier = "weak";
        }
      }
      break;
    }
    case HandRank.HighCard:
    default: {
      if (h0 > maxBoard && h1 > maxBoard) {
        madeHand = "高牌(双高张Overcards)";
      } else {
        madeHand = "高牌(空气)";
      }
      strengthTier = "air";
      break;
    }
  }

  const draws =
    communityCards.length === 3 || communityCards.length === 4
      ? detectDraws(holeCards, communityCards, evalRes.rank)
      : [];
  const blockers = detectBlockers(
    holeCards,
    communityCards,
    boardTexture,
    evalRes.rank,
  );

  let summary = madeHand;
  if (draws.length > 0) summary += ` | 听牌: ${draws.join(", ")}`;
  summary += ` | 牌面: ${boardTexture.wetness}/${boardTexture.suitedness}(高牌${rankLetter(boardTexture.highCard)})`;
  if (blockers.length > 0) summary += ` | 阻断: ${blockers.join(", ")}`;

  return {
    street: "postflop",
    madeHand,
    handRank: evalRes.rank,
    strengthTier,
    ...(draws.length > 0 ? { draws } : {}),
    boardTexture,
    ...(blockers.length > 0 ? { blockers } : {}),
    summary,
  };
}

function rankOfValue(value: number): Rank {
  const map: Record<number, Rank> = {
    2: "2",
    3: "3",
    4: "4",
    5: "5",
    6: "6",
    7: "7",
    8: "8",
    9: "9",
    10: "10",
    11: "J",
    12: "Q",
    13: "K",
    14: "A",
  };
  return map[value] ?? "2";
}

export function analyzeHand(
  holeCards: Card[],
  communityCards: Card[],
): HandAnalysis | null {
  if (holeCards.length !== 2) return null;
  if (communityCards.length < 3) return analyzePreflop(holeCards);
  return analyzePostflop(holeCards, communityCards);
}
