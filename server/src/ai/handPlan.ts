import type { GameState } from "../poker/types.js";
import { analyzeHand } from "./handAnalyzer.js";
// Per-hand cross-street working memory for an AI player. One hand = one
// bluff-intent roll (so the AI doesn't flip-flop street by street) plus the
// thoughts/plans it emitted on earlier streets.
export interface HandStreetPlan {
  street: string;
  thought?: string;
  plan?: string;
  action: string;
  invalidated?: string;
}

interface HandPlanEntry {
  bluffIntent?: boolean;
  plans: HandStreetPlan[];
}

// Bounded so a long-running server cannot accumulate hand entries forever.
const MAX_HAND_KEYS = 500;

const handStore = new Map<string, Map<string, HandPlanEntry>>();

function entryFor(handKey: string, userId: string): HandPlanEntry {
  let users = handStore.get(handKey);
  if (!users) {
    if (handStore.size >= MAX_HAND_KEYS) {
      const oldest = handStore.keys().next().value;
      if (oldest !== undefined) handStore.delete(oldest);
    }
    users = new Map();
    handStore.set(handKey, users);
  }
  let entry = users.get(userId);
  if (!entry) {
    entry = { plans: [] };
    users.set(userId, entry);
  }
  return entry;
}

export function getOrRollHandBluffIntent(
  handKey: string,
  userId: string,
  rollFn: () => boolean,
): boolean {
  const entry = entryFor(handKey, userId);
  if (entry.bluffIntent === undefined) {
    entry.bluffIntent = rollFn();
  }
  return entry.bluffIntent;
}

export function getHandPlans(
  handKey: string,
  userId: string,
): HandStreetPlan[] {
  const entry = handStore.get(handKey)?.get(userId);
  return entry ? entry.plans.slice() : [];
}

export function recordHandPlan(
  handKey: string,
  userId: string,
  plan: HandStreetPlan,
): void {
  entryFor(handKey, userId).plans.push({ ...plan });
}

export function clearHandPlan(handKey: string): void {
  handStore.delete(handKey);
}

export function clearAllHandPlansForTests(): void {
  handStore.clear();
}

// Re-evaluate only the latest line. The earlier actions are already in
// public history. Never carry an outdated instruction through a new bet.
export function reviewHandPlan(
  state: GameState,
  userId: string,
  previous?: HandStreetPlan,
) {
  if (!previous) return undefined;
  const reasons: string[] = [];
  if (previous.invalidated) reasons.push(previous.invalidated);
  const me = state.players.find((p) => p.userId === userId);
  if (!me) return undefined;
  if (!state.players.some((p) => p.userId !== userId && !p.folded && !p.allIn))
    reasons.push("对手均已全下");
  const history = state.publicActions ?? [];
  let index = history.length - 1;
  while (
    index >= 0 &&
    (history[index].userId !== userId || history[index].action === "blind")
  )
    index--;
  if (index >= 0) {
    const last = history[index];
    const high = last.streetTotal;
    for (const a of history.slice(index + 1)) {
      if (a.street !== last.street) break;
      if (a.streetTotal > high) {
        reasons.push(high > 0 ? "对手再加注" : "过牌后对手下注");
        break;
      }
    }
  }
  if (state.currentBet > me.bet && previous.street !== state.phase)
    reasons.push("新街面对下注");
  const oldCount =
    previous.street === "flop" ? 3 : previous.street === "turn" ? 4 : 0;
  if (oldCount && state.communityCards.length > oldCount) {
    const before = analyzeHand(
      me.cards,
      state.communityCards.slice(0, oldCount),
    );
    const now = analyzeHand(me.cards, state.communityCards);
    const a = before?.boardTexture,
      b = now?.boardTexture;
    if (
      a &&
      b &&
      (a.paired !== b.paired ||
        a.straightDanger !== b.straightDanger ||
        a.highCard !== b.highCard ||
        a.suitedness !== b.suitedness)
    )
      reasons.push("公共牌威胁改变");
    if (
      before?.strengthTier !== now?.strengthTier ||
      before?.handRank !== now?.handRank
    )
      reasons.push("牌力改变");
    if (before?.draws?.length && state.phase === "river")
      reasons.push("听牌已结束");
  }
  return reasons.length
    ? { street: previous.street, action: previous.action, reassess: reasons }
    : previous;
}
