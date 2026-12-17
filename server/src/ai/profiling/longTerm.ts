import { computeRates, createStats } from "./stats.js";
import type { PlayerStats } from "./types.js";

// 长期画像软封顶等效手数：超过此值时整体按比例衰减，避免远古数据僵化画像
export const LONG_TERM_EFFECTIVE_CAP = 150;
// 长期先验融入本场决策视图时的权重上限（等效手数），保证本场打满 30-45 手后由本场主导
export const LONG_TERM_PRIOR_WEIGHT_CAP = 45;
// 检测本场偏移所需的最低本场/长期样本量
export const SESSION_SHIFT_MIN_SESSION_HANDS = 10;
export const SESSION_SHIFT_MIN_LONG_TERM_HANDS = 15;

const STAT_KEYS: (keyof PlayerStats)[] = [
  "hands",
  "vpipHands",
  "pfrHands",
  "threeBetHands",
  "threeBetOpps",
  "postflopAggr",
  "postflopCalls",
  "foldToRaiseOpps",
  "foldToRaiseFolds",
  "foldToCbetOpps",
  "foldToCbetFolds",
  "sawFlopHands",
  "showdownHands",
];

export function scaleStats(stats: PlayerStats, factor: number): PlayerStats {
  const out = createStats();
  for (const key of STAT_KEYS) {
    out[key] = stats[key] * factor;
  }
  return out;
}

export function addStats(a: PlayerStats, b: PlayerStats): PlayerStats {
  const out = createStats();
  for (const key of STAT_KEYS) {
    out[key] = a[key] + b[key];
  }
  return out;
}

export function mergeWithDecay(
  base: PlayerStats,
  delta: PlayerStats,
  cap = LONG_TERM_EFFECTIVE_CAP,
): PlayerStats {
  const sum = addStats(base, delta);
  if (sum.hands > cap && cap > 0) {
    return scaleStats(sum, cap / sum.hands);
  }
  return sum;
}

export function blendProfiles(
  longTerm: PlayerStats | null,
  session: PlayerStats | null,
  priorCap = LONG_TERM_PRIOR_WEIGHT_CAP,
): PlayerStats {
  if (!longTerm || longTerm.hands <= 0) {
    return session ? { ...session } : createStats();
  }
  if (!session || session.hands <= 0) {
    return { ...longTerm };
  }
  const prior =
    longTerm.hands > priorCap
      ? scaleStats(longTerm, priorCap / longTerm.hands)
      : longTerm;
  return addStats(prior, session);
}

export function detectSessionShift(
  longTerm: PlayerStats | null,
  session: PlayerStats | null,
): string | null {
  if (
    !longTerm ||
    !session ||
    longTerm.hands < SESSION_SHIFT_MIN_LONG_TERM_HANDS ||
    session.hands < SESSION_SHIFT_MIN_SESSION_HANDS
  ) {
    return null;
  }
  const lt = computeRates(longTerm);
  const ss = computeRates(session);
  const notes: string[] = [];
  if (lt.vpip !== null && ss.vpip !== null) {
    if (ss.vpip - lt.vpip >= 15) {
      notes.push(`本场比平时明显更松(VPIP ${lt.vpip}%→${ss.vpip}%)`);
    } else if (lt.vpip - ss.vpip >= 15) {
      notes.push(`本场比平时明显更紧(VPIP ${lt.vpip}%→${ss.vpip}%)`);
    }
  }
  if (lt.af !== null && ss.af !== null) {
    if (ss.af >= lt.af * 1.6 && ss.af - lt.af >= 1.0) {
      notes.push(`本场进攻性骤增(AF ${lt.af}→${ss.af})`);
    } else if (lt.af >= ss.af * 1.6 && lt.af - ss.af >= 1.0) {
      notes.push(`本场转趋被动(AF ${lt.af}→${ss.af})`);
    }
  }
  if (
    notes.length < 2 &&
    lt.foldToRaise !== null &&
    ss.foldToRaise !== null &&
    session.foldToRaiseOpps >= 3
  ) {
    if (ss.foldToRaise - lt.foldToRaise >= 25) {
      notes.push("本场面对加注弃牌率骤升");
    } else if (lt.foldToRaise - ss.foldToRaise >= 25) {
      notes.push("本场面对加注更难弃牌");
    }
  }
  if (notes.length === 0) return null;
  return notes.slice(0, 2).join("；");
}
