// Discrete bet-sizing ladder for AI decisions. The LLM picks a size token;
// this module computes the chip amount and applies legality collapse. Mirrors
// the rounding/legality semantics of web/src/utils/quickBet.ts (the two are
// deliberate duplicates across projects; keep them in sync).

export interface SizingContext {
  phase: string;
  pot: number;
  bigBlind: number;
  currentBet: number;
  playerBet: number;
  chips: number;
  // Engine's last raise increment (GameState.minRaise).
  minRaise: number;
}

// Postflop tiers are pot fractions; preflop tiers are multipliers of the
// current total bet (which degenerates to BB multiples when unopened).
export const POSTFLOP_FRACTIONS: { token: string; fraction: number }[] = [
  { token: "1/3", fraction: 1 / 3 },
  { token: "1/2", fraction: 1 / 2 },
  { token: "2/3", fraction: 2 / 3 },
  { token: "pot", fraction: 1 },
  { token: "1.5x", fraction: 1.5 },
];

export const PREFLOP_MULTIPLIERS: { token: string; multiplier: number }[] = [
  { token: "2.5x", multiplier: 2.5 },
  { token: "3x", multiplier: 3 },
  { token: "4x", multiplier: 4 },
];

export const SIZING_TOKENS: string[] = [
  ...POSTFLOP_FRACTIONS.map((t) => t.token),
  ...PREFLOP_MULTIPLIERS.map((t) => t.token),
];

export interface SizingOption {
  token: string;
  // "allin" when the tier collapsed to a shove.
  kind: "raise" | "allin";
  // Chips to commit this round; full stack for allin.
  amount: number;
}

// Collapsing a raise tier at or above this share of the remaining stack
// produces a near-allin oddity, so it becomes an actual allin.
export const ALLIN_COLLAPSE_RATIO = 0.75;

// Mirrors src/poker/actions.ts getAvailableActions: the minimum legal raise
// commit, capped by the stack. Facing a bet it is the full re-raise (call +
// last raise increment); unopened it is simply one big blind.
export function minRaiseCommit(ctx: SizingContext): number {
  const facingBet = ctx.currentBet > ctx.playerBet;
  const minCommit = facingBet
    ? ctx.currentBet + ctx.minRaise - ctx.playerBet
    : ctx.bigBlind;
  return Math.min(Math.max(0, minCommit), ctx.chips);
}

function targetTotal(ctx: SizingContext, token: string): number | null {
  if (ctx.phase === "preflop") {
    const tier = PREFLOP_MULTIPLIERS.find((t) => t.token === token);
    if (!tier) return null;
    return Math.round(ctx.currentBet * tier.multiplier);
  }
  const tier = POSTFLOP_FRACTIONS.find((t) => t.token === token);
  if (!tier) return null;
  if (ctx.bigBlind <= 0) return null;
  const toCall = Math.max(0, ctx.currentBet - ctx.playerBet);
  if (toCall === 0) {
    // Unopened street (proactive bet): pot fraction floored to whole BB.
    return Math.floor((ctx.pot * tier.fraction) / ctx.bigBlind) * ctx.bigBlind;
  }
  // Facing a bet (raise): standard pot-raise formula
  // toCall + (pot + toCall) * fraction, floored to whole BB on top of the
  // player's existing street commitment.
  const potAfterCall = ctx.pot + toCall;
  const rawCommit = toCall + potAfterCall * tier.fraction;
  const commitRounded = Math.floor(rawCommit / ctx.bigBlind) * ctx.bigBlind;
  return ctx.playerBet + commitRounded;
}

export function resolveSizing(
  token: string,
  ctx: SizingContext,
): SizingOption | null {
  const target = targetTotal(ctx, token);
  if (target === null) return null;
  const minCommit = minRaiseCommit(ctx);
  // Small tiers collapse up to the minimum legal raise instead of being
  // dropped, preserving the model's small-sizing intent.
  const commit = Math.max(target - ctx.playerBet, minCommit);
  if (commit >= ctx.chips * ALLIN_COLLAPSE_RATIO) {
    return { token, kind: "allin", amount: ctx.chips };
  }
  return { token, kind: "raise", amount: commit };
}

// The full ladder for a decision point, in canonical order, collapsed and
// deduped (tiers collapsing to identical amounts keep the smallest tier).
export function computeSizing(ctx: SizingContext): SizingOption[] {
  const tiers =
    ctx.phase === "preflop" ? PREFLOP_MULTIPLIERS : POSTFLOP_FRACTIONS;
  const options: SizingOption[] = [];
  const seen = new Set<string>();
  for (const tier of tiers) {
    const resolved = resolveSizing(tier.token, ctx);
    if (!resolved) continue;
    const key = `${resolved.kind}:${resolved.amount}`;
    if (seen.has(key)) continue;
    seen.add(key);
    options.push(resolved);
  }
  return options;
}

// Compat/fallback path: snap a free-form amount to the nearest ladder tier.
export function snapAmount(
  amount: number | undefined,
  ctx: SizingContext,
): SizingOption | null {
  const options = computeSizing(ctx);
  if (options.length === 0) return null;
  const raises = options.filter((o) => o.kind === "raise");
  const pool = raises.length > 0 ? raises : options;
  if (amount === undefined || !Number.isFinite(amount)) return pool[0];
  let best = pool[0];
  for (const option of pool) {
    if (Math.abs(option.amount - amount) < Math.abs(best.amount - amount)) {
      best = option;
    }
  }
  return best;
}

export function isSizingToken(value: unknown): value is string {
  return typeof value === "string" && SIZING_TOKENS.includes(value);
}
