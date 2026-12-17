// Per-hand cross-street working memory for an AI player. One hand = one
// bluff-intent roll (so the AI doesn't flip-flop street by street) plus the
// thoughts/plans it emitted on earlier streets.
export interface HandStreetPlan {
  street: string;
  thought?: string;
  plan?: string;
  action: string;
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
