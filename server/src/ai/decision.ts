import { z } from "zod";
import {
  GameState,
  ActionOption,
  GamePhase,
  PlayerActionType,
} from "../poker/types.js";
import {
  buildDecisionContext,
  buildSystemPrompt,
  deriveBettingMath,
} from "./prompt.js";
import { callLlm } from "./llm.client.js";
import { config } from "../config.js";
import {
  recordAiDecision,
  AiFailReason,
  type AiDecisionTrace,
} from "./stats.js";
import { readBettingLines } from "./bettingLine.js";
import { personaOfUser, personaPreference } from "./personas.js";
import type { AiPersonaView } from "./personas.js";
import {
  cachedLessonsForPersona,
  LESSON_INJECTION_MAX,
} from "./reflection/store.js";
import type { ProfileView, HandRecord } from "./profiling/types.js";
import type { SelfReviewView } from "./selfreview/store.js";
import { buildEquityHint, type EquityHint } from "./equityRanges.js";
import {
  resolveSizing,
  snapAmount,
  isSizingToken,
  type SizingContext,
} from "./sizing.js";
import {
  getOrRollHandBluffIntent,
  getHandPlans,
  recordHandPlan,
  reviewHandPlan,
  type HandStreetPlan,
} from "./handPlan.js";
import type { AiMoodView } from "./humanize/mood.js";

export interface AiAction {
  action: PlayerActionType;
  amount?: number;
}

// One legal option of a normalized policy: weight is a probability, all
// weights of a returned policy sum to 1.
export interface PolicyOption {
  action: PlayerActionType;
  weight: number;
  amount?: number;
  // Sizing token the raise was resolved from (see sizing.ts).
  size?: string;
}

const decisionSchema = z.object({
  action: z.enum(["fold", "check", "call", "raise", "allin"]),
  amount: z.number().finite().optional(),
  size: z.string().optional(),
  thought: z.string().optional(),
  plan: z.string().optional(),
});

const policyOptionSchema = z.object({
  action: z.enum(["fold", "check", "call", "raise", "allin"]),
  weight: z.number().positive().finite(),
  amount: z.number().finite().optional(),
  size: z.string().optional(),
});

const policySchema = z.object({
  thought: z.string().optional(),
  plan: z.string().optional(),
  options: z.array(policyOptionSchema).min(1).max(5),
});

// The model occasionally emits common synonyms instead of the exact action
// vocabulary; map them instead of rejecting the whole decision.
const ACTION_ALIASES: Record<string, string> = {
  bet: "raise",
  "all-in": "allin",
  all_in: "allin",
};

// Soft bias, not a directive: the bluff line becomes one candidate among the
// option weights and may be dropped on later streets when the story breaks.
const BLUFF_BIAS_HINT =
  "本手牌面若允许，可将诈唬线路作为候选之一纳入分布、赋予与你人格诈唬频率相符的权重；若后续街面恶化或故事线不成立，允许降低或移除该选项——不必强行贯彻。";

// Server-side dice for the per-hand bluff bias. Injectable so tests can
// pin the outcome; defaults to Math.random in production.
let decisionRng: () => number = Math.random;
export function setAiDecisionRngForTests(rng?: () => number): void {
  decisionRng = rng ?? Math.random;
}

// Separate RNG for the policy sampling roll so tests can pin the bluff dice
// and the sample pick independently.
let sampleRng: () => number = Math.random;
export function setAiPolicySampleRngForTests(rng?: () => number): void {
  sampleRng = rng ?? Math.random;
}

// Per-street bluff multipliers. River is the most valuable bluff street (no
// future streets, maximal fold equity), so it tilts above flop/turn.
const PHASE_FACTORS: Partial<Record<GamePhase, number>> = {
  preflop: 0.6,
  flop: 1.0,
  turn: 1.0,
  river: 1.25,
};

// Kept exported for signature compatibility; single-option weights are no
// longer capped — pure strategies execute the model's true intent.
export const POLICY_MAX_SINGLE_WEIGHT = 1.0;

function imageFactorOf(selfReview?: SelfReviewView | null): number {
  if (!selfReview) return 1.0;
  const { attempts, successRate } = selfReview.bluffs;
  if (attempts === 0 || successRate === null) return 1.0;
  if (successRate >= 67 && attempts >= 3) return 1.2;
  if (successRate < 34 && attempts >= 2) return 0.5;
  return 1.0;
}

function opponentFactorOf(
  canCbet: boolean,
  opponentProfiles?: ProfileView[],
): number {
  const ready = (opponentProfiles ?? []).filter(
    (p) => p.ready && p.stats && p.stats.hands >= 15,
  );
  // Do not turn one observed showdown into a permanent calling-station read.
  const enough = (
    p: ProfileView,
    metric: "wtsd" | "foldToRaise" | "foldToCbet",
  ) => !p.opportunities || p.opportunities[metric] >= 5;
  if (ready.some((p) => enough(p, "wtsd") && (p.stats!.wtsd ?? 0) >= 50))
    return 0.5;
  const foldRates = ready
    .map((p) => {
      if (canCbet && enough(p, "foldToCbet") && p.stats!.foldToCbet !== null)
        return p.stats!.foldToCbet;
      return enough(p, "foldToRaise") ? p.stats!.foldToRaise : null;
    })
    .filter((v): v is number => v !== null);
  if (foldRates.length === 0) return 1.0;
  const avg = foldRates.reduce((a, b) => a + b, 0) / foldRates.length;
  if (avg >= 60) return 1.3;
  if (avg <= 30) return 0.5;
  return 1.0;
}

export interface BluffHintBreakdown {
  rate: number;
  phaseFactor: number;
  imageFactor: number;
  opponentFactor: number;
}

// Dynamic per-decision bluff probability: persona baseline modulated by the
// street, the AI's own recent bluff record (table image), and opponents'
// observed fold tendencies. Clamped so no factor combination runs away.
export function bluffHintBreakdown(
  persona: AiPersonaView | null,
  phase: GamePhase,
  selfReview?: SelfReviewView | null,
  opponentProfiles?: ProfileView[],
  canCbet = phase === "flop",
): BluffHintBreakdown {
  const phaseFactor = PHASE_FACTORS[phase] ?? 1.0;
  const imageFactor = imageFactorOf(selfReview);
  const opponentFactor = opponentFactorOf(canCbet, opponentProfiles);
  const base = persona?.bluffHintRate ?? 0;
  const rate = Math.min(
    Math.max(base * phaseFactor * imageFactor * opponentFactor, 0),
    0.6,
  );
  return { rate, phaseFactor, imageFactor, opponentFactor };
}

export function effectiveBluffHintRate(
  persona: AiPersonaView | null,
  phase: GamePhase,
  selfReview?: SelfReviewView | null,
  opponentProfiles?: ProfileView[],
): number {
  return bluffHintBreakdown(persona, phase, selfReview, opponentProfiles).rate;
}

function normalizeRaw(raw: Record<string, unknown>): Record<string, unknown> {
  const action =
    typeof raw.action === "string"
      ? raw.action.trim().toLowerCase()
      : raw.action;
  const mapped =
    typeof action === "string" ? (ACTION_ALIASES[action] ?? action) : action;
  return mapped === raw.action ? raw : { ...raw, action: mapped };
}

// Guaranteed-legal default: check when possible, otherwise fold.
export function fallbackAction(availableActions: ActionOption[]): AiAction {
  if (availableActions.some((a) => a.type === "check"))
    return { action: "check" };
  return { action: "fold" };
}

// Mirrors src/poker/actions.ts isValidAction but works on the option list.
function isActionAllowed(
  availableActions: ActionOption[],
  action: string,
  amount?: number,
): boolean {
  return availableActions.some((a) => {
    if (a.type !== action) return false;
    if (action === "raise" || action === "allin") {
      if (amount === undefined || !Number.isSafeInteger(amount) || amount < 0) {
        return false;
      }
      if (action === "allin" && amount === 0) return false;
      if (a.min !== undefined && amount < a.min) return false;
      if (a.max !== undefined && amount > a.max) return false;
    }
    return true;
  });
}

interface RawPolicyOption {
  action: string;
  weight: number;
  amount?: number;
  size?: string;
}

// Validates and normalizes a raw policy into a samplable distribution:
// alias mapping, raise sizing resolved through the fixed ladder (size token,
// or a legacy amount snapped to the nearest tier), per-option legality,
// free-check fold filtering, a single-option rescue, and exact probability
// normalization. Returns null only when no option survives.
export function normalizePolicyOptions(
  rawOptions: RawPolicyOption[],
  availableActions: ActionOption[],
  sizingCtx: SizingContext,
): PolicyOption[] | null {
  const canCheck = availableActions.some((a) => a.type === "check");
  const legal: {
    action: PlayerActionType;
    rawWeight: number;
    amount?: number;
    size?: string;
  }[] = [];
  for (const raw of rawOptions) {
    const lowered =
      typeof raw.action === "string" ? raw.action.trim().toLowerCase() : "";
    let action = (ACTION_ALIASES[lowered] ?? lowered) as PlayerActionType;
    let amount = raw.amount;
    let size: string | undefined;
    // A free check can never be folded away.
    if (canCheck && action === "fold") continue;
    // Facing a bet larger than the stack, the engine offers no plain call —
    // allin is the equivalent capped call. Remap so the model's intent
    // survives instead of collapsing the policy to a fold-only rescue.
    // A check option means no bet is faced (toCall = 0), so a stray call
    // there is a model error and stays dropped.
    if (
      action === "call" &&
      !availableActions.some((a) => a.type === "call") &&
      !availableActions.some((a) => a.type === "check") &&
      availableActions.some((a) => a.type === "allin")
    ) {
      action = "allin";
      amount = availableActions.find((a) => a.type === "allin")!.amount;
    }
    if (action === "raise") {
      const trimmed = typeof raw.size === "string" ? raw.size.trim() : "";
      let resolved = isSizingToken(trimmed)
        ? resolveSizing(trimmed, sizingCtx)
        : null;
      // Compat: a legacy free-form amount snaps to the nearest tier.
      if (!resolved && raw.amount !== undefined) {
        resolved = snapAmount(raw.amount, sizingCtx);
      }
      // Missing or unusable size: drop this option rather than guess.
      if (!resolved) continue;
      if (resolved.kind === "allin") {
        action = "allin";
        amount =
          availableActions.find((a) => a.type === "allin")?.amount ??
          resolved.amount;
      } else {
        amount = resolved.amount;
      }
      size = resolved.token;
    } else if (action === "allin") {
      amount = availableActions.find((a) => a.type === "allin")?.amount;
    }
    if (!isActionAllowed(availableActions, action, amount)) continue;
    // Sum equivalent outcomes before normalizing. The engine sets the cost
    // of calls and ignores amounts on checks/folds. Only raises vary in size.
    const existing = legal.find(
      (o) => o.action === action && (action !== "raise" || o.amount === amount),
    );
    if (existing) existing.rawWeight += raw.weight;
    else legal.push({ action, rawWeight: raw.weight, amount, size });
  }

  if (legal.length === 0) return null;
  // Single-option rescue: a degenerate one-option policy (or a wider one that
  // collapsed to a single legal option) still names the model's intent —
  // execute it instead of dropping to an unrelated check/fold fallback.
  if (legal.length === 1) {
    const only = legal[0];
    return [
      { action: only.action, weight: 1, amount: only.amount, size: only.size },
    ];
  }

  const total = legal.reduce((sum, o) => sum + o.rawWeight, 0);
  if (total <= 0 || !Number.isFinite(total)) return null;
  const probs = legal.map((o) => o.rawWeight / total);

  return legal.map((o, i) => ({
    action: o.action,
    weight: probs[i],
    amount: o.amount,
    size: o.size,
  }));
}

// Weighted pick over a normalized policy. roll is clamped into [0, 1).
export function samplePolicyOption(
  options: PolicyOption[],
  roll: number,
): PolicyOption {
  let target = Math.min(Math.max(roll, 0), 1 - 1e-9);
  for (const opt of options) {
    target -= opt.weight;
    if (target < 0) return opt;
  }
  return options[options.length - 1];
}

// LLM-driven decision with a hard fallback: the game must never stall on an
// AI turn, so every failure path returns fallbackAction. Output parsing is
// three-tier: mixed policy (sampled server-side) -> legacy single action ->
// fallback.
export async function decideAiAction(
  state: GameState,
  userId: string,
  availableActions: ActionOption[],
  opponentProfiles?: ProfileView[],
  selfReview?: SelfReviewView | null,
  recentHands?: HandRecord[],
  opts?: {
    handKey?: string;
    mood?: AiMoodView | null;
    onDecision?: (trace: AiDecisionTrace, plan: HandStreetPlan) => void;
  },
): Promise<AiAction> {
  const fallback = fallbackAction(availableActions);
  const me = state.players.find((p) => p.userId === userId);
  const persona = personaOfUser(userId);
  // Cross-match distilled lessons; the switch also gates injection so a
  // disabled feature returns the prompt exactly to its pre-lesson shape.
  const lessons =
    config.aiReflectionEnabled && persona
      ? cachedLessonsForPersona(persona.slug).slice(0, LESSON_INJECTION_MAX)
      : undefined;
  const live = state.players.filter((p) => p.userId !== userId && !p.folded);
  const foldable = live.filter((p) => !p.allIn && p.chips > 0);
  const targets = opponentProfiles?.filter((v) =>
    foldable.some((p) => p.userId === v.userId),
  );
  const canCbet =
    state.phase === "flop" &&
    state.currentBet === 0 &&
    readBettingLines(state).aggressors.get("preflop") === userId;
  const bluffHint = bluffHintBreakdown(
    persona,
    state.phase,
    selfReview,
    targets,
    canCbet,
  );
  const previous = opts?.handKey
    ? getHandPlans(opts.handKey, userId).at(-1)
    : undefined;
  const reviewed = reviewHandPlan(state, userId, previous);
  const planReview =
    reviewed && "reassess" in reviewed ? reviewed.reassess : undefined;
  // Roll once per hand. Even a positive intent needs a live target and a
  // credible line on this street. No automatic re-roll after resistance.
  let rolled = false;
  const roll = () => {
    rolled = true;
    return decisionRng() < bluffHint.rate;
  };
  const canPressure =
    foldable.length > 0 && !!me && me.chips > state.currentBet - me.bet;
  const bluffIntent =
    !!persona &&
    canPressure &&
    (opts?.handKey
      ? getOrRollHandBluffIntent(opts.handKey, userId, roll)
      : roll());
  const bluffRoll: AiDecisionTrace["bluffRoll"] =
    !persona || !canPressure ? "none" : rolled ? "new" : "reused";
  const bluffBias =
    bluffIntent &&
    !planReview &&
    live.length === foldable.length &&
    (rolled || bluffHint.opponentFactor >= 1);
  const { toCall: callCost, effectivePot } = deriveBettingMath(state, userId);

  // Equity anchor is advisory only: a failure must never affect the
  // decision. Skipped entirely when the policy switch is off so the legacy
  // context shape is restored verbatim.
  let equityHint: EquityHint | undefined;
  if (config.aiPolicyEnabled) {
    try {
      equityHint =
        buildEquityHint(state, userId, opponentProfiles) ?? undefined;
    } catch {
      equityHint = undefined;
    }
  }

  // Sizing ladder context for resolving size tokens in both output formats.
  // Uses only this player's own view of the state.
  const sizingCtx: SizingContext = {
    phase: state.phase,
    pot: state.pot,
    bigBlind: state.bigBlind,
    currentBet: state.currentBet,
    playerBet: me?.bet ?? 0,
    chips: me?.chips ?? 0,
    minRaise: state.minRaise,
  };

  const meta = {
    username: me?.username ?? userId,
    phase: state.phase,
    handNo: state.handNumber,
    toCall: me ? Math.max(0, state.currentBet - me.bet) : 0,
    pot: state.pot,
    personaSlug: persona?.slug,
    bluffBias,
    bluffRate: rolled ? bluffHint.rate : undefined,
    bluffRoll,
    phaseFactor: persona ? bluffHint.phaseFactor : undefined,
    imageFactor: persona ? bluffHint.imageFactor : undefined,
    opponentFactor: persona ? bluffHint.opponentFactor : undefined,
  };
  let inputOptions: AiDecisionTrace["inputOptions"];
  const cleanOption = (o: z.infer<typeof policyOptionSchema>) => ({
    action: o.action,
    weight: o.weight,
    amount: o.action === "raise" ? o.amount : undefined,
    size: o.size && isSizingToken(o.size.trim()) ? o.size.trim() : undefined,
  });
  const finish = (
    result: AiAction,
    source: "llm" | "fallback",
    failReason?: AiFailReason,
    detail?: {
      thought?: string;
      plan?: string;
      outputFormat: "policy" | "single";
      policy?: NonNullable<AiDecisionTrace["policy"]>;
      size?: string;
      invalidated?: string;
    },
  ): AiAction => {
    const trace: AiDecisionTrace = {
      version: "p2",
      source,
      failReason,
      personaSlug: meta.personaSlug,
      inputOptions,
      outputFormat: detail?.outputFormat,
      policy: detail?.policy,
      selected: result.action,
      amount: result.amount,
      equityPct: equityHint?.equityPct,
      basis: equityHint?.basis,
      callCost,
      effectivePot,
      netEV: equityHint?.call?.netEV,
      bluffIntent,
      bluffBias,
      bluffRoll,
      bluffRate: meta.bluffRate,
      opponentFactor: bluffHint.opponentFactor,
      foldable: foldable.length,
      planReview,
    };
    recordAiDecision({
      ...meta,
      source,
      failReason,
      inputOptions,
      outputFormat: detail?.outputFormat,
      policy: detail?.policy?.map((o) => ({
        ...o,
        weight: Math.round(o.weight * 1000) / 10,
      })),
      sizeToken: detail?.size,
      equityPct: equityHint?.equityPct,
      finalAction: result.action,
      finalAmount: result.amount,
    });
    const plan: HandStreetPlan = {
      street: meta.phase,
      action: result.action,
      thought: detail?.thought,
      plan: detail?.plan,
      ...(detail?.invalidated ? { invalidated: detail.invalidated } : {}),
    };
    // Live tables commit after acceptance. Standalone callers have no
    // post-processing and use the sampled action directly.
    if (opts?.onDecision) opts.onDecision(trace, plan);
    else if (opts?.handKey) recordHandPlan(opts.handKey, userId, plan);
    return result;
  };

  try {
    const previousPlans = reviewed ? [reviewed] : undefined;
    const context = buildDecisionContext(
      state,
      userId,
      opponentProfiles,
      selfReview,
      recentHands,
      equityHint,
      previousPlans,
      opts?.mood,
    );
    if (persona && canPressure) {
      const preflop = state.phase === "preflop";
      context.stylePreference = personaPreference(
        persona.slug,
        preflop,
        preflop ? state.currentBet > state.bigBlind : callCost > 0,
      );
    }
    if (bluffBias) context.bluffBias = BLUFF_BIAS_HINT;

    let timer: ReturnType<typeof setTimeout> | undefined;
    // Grace margin over the fetch-level abort so the outer race is the
    // last-resort guard, not the primary timeout.
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), config.aiTimeoutMs + 500);
    });
    const raw = await Promise.race([
      callLlm(buildSystemPrompt(persona, lessons), JSON.stringify(context), {
        temperature: persona?.temperature ?? config.aiDecisionTemperature,
        maxTokens: config.aiDecisionMaxTokens,
      }),
      timeout,
    ]);
    if (timer) clearTimeout(timer);
    if (!raw) return finish(fallback, "fallback", "no_response");

    // Tier 1: mixed policy.
    if (config.aiPolicyEnabled) {
      const policyParsed = policySchema.safeParse(raw);
      if (policyParsed.success) {
        inputOptions = policyParsed.data.options.map(cleanOption);
        const options = normalizePolicyOptions(
          policyParsed.data.options,
          availableActions,
          sizingCtx,
        );
        if (options) {
          // SPR and estimated equity inform the model only. Sample the same
          // legal distribution we log, including pure folds.
          const picked = samplePolicyOption(options, sampleRng());
          // A plan for the primary line cannot dictate the continuation
          // of a different sampled branch.
          const primary = policyParsed.data.options.reduce((a, b) =>
            a.weight >= b.weight ? a : b,
          );
          const expected = normalizePolicyOptions(
            [primary],
            availableActions,
            sizingCtx,
          )?.[0];
          const matchesPlan =
            picked.action === primary.action &&
            expected?.action === picked.action &&
            (picked.action !== "raise" || picked.amount === expected.amount);
          return finish(
            { action: picked.action, amount: picked.amount },
            "llm",
            undefined,
            {
              thought: policyParsed.data.thought,
              plan: policyParsed.data.plan,
              invalidated: !matchesPlan ? "采样选择其他分支" : undefined,
              outputFormat: "policy",
              policy: options.map((o) => ({
                ...o,
                amount:
                  o.action === "raise" || o.action === "allin"
                    ? o.amount
                    : undefined,
              })),
              size: picked.size,
            },
          );
        }
        // No legal option survived: the payload has no top-level action, so
        // the single-action tier below cannot rescue it — fall through.
      }
    }

    // Tier 2: legacy single action (compat path, also the only tier when the
    // policy switch is off).
    const parsed = decisionSchema.safeParse(normalizeRaw(raw));
    if (!parsed.success) return finish(fallback, "fallback", "schema");

    inputOptions = [cleanOption({ ...parsed.data, weight: 1 })];
    let { action } = parsed.data;
    let { amount } = parsed.data;
    let sizeToken: string | undefined;

    // A free check can never be folded away.
    if (action === "fold" && availableActions.some((a) => a.type === "check")) {
      action = "check";
      amount = undefined;
    }

    if (action === "raise") {
      const sizeRaw =
        typeof parsed.data.size === "string" ? parsed.data.size.trim() : "";
      let resolved = isSizingToken(sizeRaw)
        ? resolveSizing(sizeRaw, sizingCtx)
        : null;
      // Compat: a legacy free-form amount snaps to the nearest tier instead
      // of failing the switch-over with a fallback spike.
      if (!resolved) resolved = snapAmount(amount, sizingCtx);
      if (!resolved) return finish(fallback, "fallback", "illegal");
      if (resolved.kind === "allin") {
        action = "allin";
        amount = availableActions.find((a) => a.type === "allin")?.amount;
      } else {
        amount = resolved.amount;
      }
      sizeToken = resolved.token;
    }

    // Allin never validates the model's amount; the engine uses the full stack.
    if (action === "allin") {
      amount = availableActions.find((a) => a.type === "allin")?.amount;
    }

    if (!isActionAllowed(availableActions, action, amount))
      return finish(fallback, "fallback", "illegal");

    return finish({ action, amount }, "llm", undefined, {
      thought: parsed.data.thought,
      plan: parsed.data.plan,
      invalidated: action !== parsed.data.action ? "合法动作转换" : undefined,
      outputFormat: "single",
      size: sizeToken,
    });
  } catch {
    return finish(fallback, "fallback", "error");
  }
}
