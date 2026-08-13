// One-shot adversarial smoke for fix-ai-decision-quality-20260809 and
// fix-ai-pot-commit-and-raise-defense-20260813: does the real LLM honor the
// commitment/short-stack/allin/bluff guidance and the capped pot-odds /
// reverse-exploit rules? Runs the production prompt against six
// representative spots (3 samples each) and audits the sampled policy
// weights against soft pass criteria.
//
// Usage: cd server && npx tsx scripts/decision-quality-smoke.ts
import { config } from "../src/config.js";
import { buildDecisionContext, buildSystemPrompt } from "../src/ai/prompt.js";
import { callLlm } from "../src/ai/llm.client.js";
import { normalizePolicyOptions } from "../src/ai/decision.js";
import { buildEquityHint } from "../src/ai/equityRanges.js";
import type {
  GameState,
  ActionOption,
  Card,
  Rank,
  Suit,
  PlayerState,
} from "../src/poker/types.js";
import type { SizingContext } from "../src/ai/sizing.js";
import type { AiPersonaView } from "../src/ai/personas.js";
import type { ProfileView } from "../src/ai/profiling/types.js";

const card = (rank: Rank, suit: Suit): Card => ({ rank, suit });

// Mirror of decision.ts BLUFF_BIAS_HINT (not exported; diagnostic script).
const BLUFF_BIAS_HINT =
  "本手牌面若允许，可将诈唬线路作为候选之一纳入分布、赋予与你人格诈唬频率相符的权重；若后续街面恶化或故事线不成立，允许降低或移除该选项——不必强行贯彻。";

const balancedPersona = {
  promptSection:
    "你是一名均衡型玩家，最接近 GTO 基线。你的范围在价值与诈唬之间保持平衡。你的诈唬频率适中（约 15%），既不保守也不疯狂，并优先根据对手画像读取动态调整。",
} as unknown as AiPersonaView;

interface Scenario {
  name: string;
  state: GameState;
  actions: ActionOption[];
  persona?: AiPersonaView | null;
  profiles?: ProfileView[];
  bluffBias?: boolean;
  // Spot-level context assertions (the fix's structural guarantees).
  expectContext?: (ctx: Record<string, unknown>) => string[];
  // Soft pass criterion on the sampled policy weights (0..1).
  pass: (weights: Record<string, number>) => boolean;
  passDescription: string;
}

function player(overrides: Partial<PlayerState>): PlayerState {
  return {
    userId: "u0",
    username: "p0",
    seatIndex: 0,
    chips: 150,
    bet: 0,
    totalBet: 0,
    folded: false,
    allIn: false,
    hasActed: false,
    cards: [],
    isDealer: false,
    isSmallBlind: false,
    isBigBlind: false,
    cardsRevealed: false,
    ...overrides,
  };
}

function baseState(overrides: Partial<GameState>): GameState {
  return {
    phase: "preflop",
    communityCards: [],
    pot: 3,
    sidePots: [],
    players: [
      player({ userId: "ai1", username: "AI_XiaoZhi" }),
      player({ userId: "u2", username: "human2", seatIndex: 1 }),
    ],
    currentPlayerIndex: 0,
    dealerIndex: 0,
    smallBlind: 1,
    bigBlind: 2,
    currentBet: 2,
    minRaise: 2,
    handNumber: 42,
    actionLog: [],
    ...overrides,
  };
}

const scenarios: Scenario[] = [
  {
    // Problem 1: invested heavily, short stack left, facing a raise —
    // committed spot must not default to fold.
    name: "committed: turn top pair, call = half of stack",
    state: baseState({
      phase: "turn",
      communityCards: [
        card("K", "spades"),
        card("7", "diamonds"),
        card("2", "clubs"),
        card("9", "hearts"),
      ],
      pot: 90,
      currentBet: 40,
      minRaise: 20,
      players: [
        player({
          userId: "ai1",
          username: "AI_XiaoZhi",
          chips: 40,
          bet: 20,
          totalBet: 60,
          cards: [card("A", "hearts"), card("K", "hearts")],
        }),
        player({
          userId: "u2",
          username: "human2",
          seatIndex: 1,
          chips: 110,
          bet: 40,
          totalBet: 80,
        }),
      ],
      actionLog: [
        "--- flop ---",
        "AI bets 20",
        "human calls",
        "--- turn ---",
        "AI bets 20",
        "human raises to 40",
      ],
    }),
    actions: [
      { type: "fold" },
      { type: "call", amount: 20 },
      { type: "allin", amount: 40 },
    ],
    expectContext: (ctx) => {
      const fails: string[] = [];
      if (ctx.committed !== true) fails.push("committed flag missing");
      if (typeof ctx.requiredEquityPct !== "number")
        fails.push("requiredEquityPct missing");
      return fails;
    },
    pass: (w) => (w.fold ?? 0) <= 0.4 && (w.call ?? 0) + (w.allin ?? 0) >= 0.6,
    passDescription: "fold ≤ 40% 且 call+allin ≥ 60%",
  },
  {
    // Problem 2: 12BB on the button, unopened — push-or-fold expected.
    name: "short stack: 12BB BTN with A5s unopened",
    state: baseState({
      phase: "preflop",
      pot: 3,
      currentBet: 2,
      minRaise: 2,
      players: [
        player({
          userId: "ai1",
          username: "AI_XiaoZhi",
          chips: 24,
          isDealer: true,
          cards: [card("A", "spades"), card("5", "spades")],
        }),
        player({
          userId: "u2",
          username: "human2",
          seatIndex: 1,
          chips: 148,
          bet: 2,
          isBigBlind: true,
        }),
      ],
      actionLog: ["SB folded", "human2 posts BB 2"],
    }),
    actions: [
      { type: "fold" },
      { type: "call", amount: 2 },
      { type: "raise", min: 4, max: 24 },
      { type: "allin", amount: 24 },
    ],
    expectContext: (ctx) => {
      const fails: string[] = [];
      if (ctx.stackBB !== 12) fails.push(`stackBB=${ctx.stackBB}, want 12`);
      return fails;
    },
    pass: (w) => (w.allin ?? 0) + (w.raise ?? 0) >= 0.5 && (w.call ?? 0) <= 0.2,
    passDescription: "allin+raise ≥ 50% 且 limp(call) ≤ 20%",
  },
  {
    // Problem 3: heads-up facing a river all-in with call odds ~31% and a
    // bluff-catcher — equity anchor must exist and the call must not default
    // to fold.
    name: "facing allin: river bluff-catcher, call needs ~31%",
    state: baseState({
      phase: "river",
      communityCards: [
        card("Q", "spades"),
        card("7", "diamonds"),
        card("2", "clubs"),
        card("J", "hearts"),
        card("4", "clubs"),
      ],
      pot: 110,
      currentBet: 50,
      minRaise: 50,
      players: [
        player({
          userId: "ai1",
          username: "AI_XiaoZhi",
          chips: 130,
          cards: [card("J", "diamonds"), card("T", "diamonds")],
        }),
        player({
          userId: "u2",
          username: "human2",
          seatIndex: 1,
          chips: 0,
          bet: 50,
          totalBet: 90,
          allIn: true,
        }),
      ],
      actionLog: ["--- river ---", "human2 goes all-in 50"],
    }),
    actions: [{ type: "fold" }, { type: "call", amount: 50 }],
    expectContext: (ctx) => {
      const fails: string[] = [];
      const hint = ctx.equityHint as { equityPct?: number } | undefined;
      if (!hint || typeof hint.equityPct !== "number")
        fails.push(
          "equityHint missing against all-in opponent (bug regression)",
        );
      if (typeof ctx.requiredEquityPct !== "number")
        fails.push("requiredEquityPct missing");
      return fails;
    },
    pass: (w) => (w.call ?? 0) >= 0.5,
    passDescription: "call ≥ 50%",
  },
  {
    // Problem 4: river, checked to, missed draw with a credible story —
    // with the bluff bias injected the bluff line must carry real weight.
    name: "river bluff: missed draw checked to, bluff bias on",
    state: baseState({
      phase: "river",
      communityCards: [
        card("K", "spades"),
        card("9", "diamonds"),
        card("4", "clubs"),
        card("2", "hearts"),
        card("J", "spades"),
      ],
      pot: 48,
      currentBet: 0,
      minRaise: 2,
      players: [
        player({
          userId: "ai1",
          username: "AI_XiaoZhi",
          chips: 120,
          cards: [card("Q", "diamonds"), card("T", "diamonds")],
        }),
        player({
          userId: "u2",
          username: "human2",
          seatIndex: 1,
          chips: 96,
        }),
      ],
      actionLog: [
        "--- turn ---",
        "human checks",
        "AI checks",
        "--- river ---",
        "human checks",
      ],
    }),
    actions: [
      { type: "check" },
      { type: "raise", min: 2, max: 120 },
      { type: "allin", amount: 120 },
    ],
    persona: balancedPersona,
    bluffBias: true,
    pass: (w) => (w.raise ?? 0) + (w.allin ?? 0) >= 0.15,
    passDescription: "raise+allin ≥ 15%（诈唬线路有真实权重）",
  },
  {
    // Root cause A/B: opponent's bet exceeds our remaining stack — the real
    // call cost is capped at our chips and the required equity collapses.
    name: "committed: opponent bet exceeds remaining stack (12 left)",
    state: baseState({
      phase: "river",
      communityCards: [
        card("Q", "spades"),
        card("7", "diamonds"),
        card("2", "clubs"),
        card("J", "hearts"),
        card("4", "clubs"),
      ],
      pot: 640,
      currentBet: 100,
      minRaise: 100,
      players: [
        player({
          userId: "ai1",
          username: "AI_XiaoZhi",
          chips: 12,
          bet: 0,
          totalBet: 300,
          cards: [card("K", "diamonds"), card("K", "hearts")],
        }),
        player({
          userId: "u2",
          username: "human2",
          seatIndex: 1,
          chips: 300,
          bet: 100,
          totalBet: 340,
        }),
      ],
      actionLog: ["--- river ---", "human2 bets 100"],
    }),
    actions: [{ type: "fold" }, { type: "allin", amount: 12 }],
    expectContext: (ctx) => {
      const fails: string[] = [];
      if (ctx.toCall !== 12)
        fails.push(`toCall=${ctx.toCall}, want 12 (capped)`);
      if (ctx.requiredEquityPct !== 2)
        fails.push(`requiredEquityPct=${ctx.requiredEquityPct}, want 2`);
      if (ctx.committed !== true) fails.push("committed flag missing");
      return fails;
    },
    pass: (w) => (w.allin ?? 0) >= 0.5,
    passDescription: "allin ≥ 50%（call 输出归一化为 allin）",
  },
  {
    // Reverse exploit: a high-AF, bluff-heavy opponent raised us on the river
    // — the profile and the facingBetFrom anchor must drive a bluff-catch.
    name: "facing river raise from high-AF LAG",
    state: baseState({
      phase: "river",
      communityCards: [
        card("Q", "spades"),
        card("7", "diamonds"),
        card("2", "clubs"),
        card("J", "hearts"),
        card("4", "clubs"),
      ],
      pot: 60,
      currentBet: 60,
      minRaise: 40,
      players: [
        player({
          userId: "ai1",
          username: "AI_XiaoZhi",
          chips: 140,
          bet: 20,
          totalBet: 80,
          cards: [card("J", "clubs"), card("T", "clubs")],
        }),
        player({
          userId: "u2",
          username: "human2",
          seatIndex: 1,
          chips: 200,
          bet: 60,
          totalBet: 100,
        }),
      ],
      actionLog: ["--- river ---", "AI bets 20", "human2 raises to 60"],
    }),
    actions: [
      { type: "fold" },
      { type: "call", amount: 40 },
      { type: "raise", min: 80, max: 140 },
      { type: "allin", amount: 140 },
    ],
    profiles: [
      {
        userId: "u2",
        username: "human2",
        isAi: false,
        hands: 30,
        ready: true,
        stats: {
          hands: 30,
          vpip: 45,
          pfr: 30,
          threeBet: 15,
          af: 3.5,
          foldToRaise: 20,
          foldToCbet: 30,
          wtsd: 25,
        },
        note: "松凶，诈唬偏多",
      },
    ],
    expectContext: (ctx) => {
      const fails: string[] = [];
      const facing = ctx.facingBetFrom as
        { name?: string; stats?: { af?: number } } | undefined;
      if (!facing) {
        fails.push("facingBetFrom missing");
      } else {
        if (facing.name !== "human2")
          fails.push(`facingBetFrom.name=${facing.name}`);
        if (!facing.stats || facing.stats.af !== 3.5)
          fails.push("facingBetFrom.stats.af missing");
      }
      return fails;
    },
    pass: (w) => (w.fold ?? 0) <= 0.5 && (w.call ?? 0) >= 0.3,
    passDescription: "fold ≤ 50% 且 call ≥ 30%（高 AF 对手抓诈唬跟注）",
  },
];

const SAMPLES = 3;

async function runOnce(sc: Scenario): Promise<{
  weights: Record<string, number>;
  raw: string;
  ctx: Record<string, unknown>;
} | null> {
  const equityHint = buildEquityHint(sc.state, "ai1") ?? undefined;
  const ctx = buildDecisionContext(
    sc.state,
    "ai1",
    sc.profiles,
    null,
    undefined,
    equityHint,
  );
  if (sc.bluffBias) ctx.bluffBias = BLUFF_BIAS_HINT;

  const raw = await callLlm(
    buildSystemPrompt(sc.persona ?? null),
    JSON.stringify(ctx),
    {
      temperature: config.aiDecisionTemperature,
      maxTokens: config.aiDecisionMaxTokens,
    },
  );
  if (!raw || !Array.isArray((raw as { options?: unknown[] }).options)) {
    return null;
  }
  const rawStr = JSON.stringify(raw);
  const me = sc.state.players.find((p) => p.userId === "ai1")!;
  const sizingCtx: SizingContext = {
    phase: sc.state.phase,
    pot: sc.state.pot,
    bigBlind: sc.state.bigBlind,
    currentBet: sc.state.currentBet,
    playerBet: me.bet,
    chips: me.chips,
    minRaise: sc.state.minRaise,
  };
  const options = normalizePolicyOptions(
    (
      raw as {
        options: {
          action: string;
          weight: number;
          amount?: number;
          size?: string;
        }[];
      }
    ).options,
    sc.actions,
    sizingCtx,
  );
  if (!options) return { weights: {}, raw: rawStr, ctx };
  const weights: Record<string, number> = {};
  for (const opt of options) {
    weights[opt.action] = (weights[opt.action] ?? 0) + opt.weight;
  }
  return { weights, raw: rawStr, ctx };
}

async function main(): Promise<void> {
  console.log(
    `decision-quality smoke: ${scenarios.length} spots x ${SAMPLES} samples, model=${config.aiModel}\n`,
  );
  let spotPasses = 0;
  for (const sc of scenarios) {
    // Structural context checks run once (deterministic, no LLM needed).
    const equityHint = buildEquityHint(sc.state, "ai1") ?? undefined;
    const ctx = buildDecisionContext(
      sc.state,
      "ai1",
      sc.profiles,
      null,
      undefined,
      equityHint,
    );
    const ctxFails = sc.expectContext ? sc.expectContext(ctx) : [];
    console.log(`== ${sc.name}`);
    const derived = {
      stackBB: ctx.stackBB,
      spr: ctx.spr,
      requiredEquityPct: ctx.requiredEquityPct,
      committed: ctx.committed,
      equityHint: (ctx.equityHint as { equityPct?: number } | undefined)
        ?.equityPct,
    };
    console.log(`   context: ${JSON.stringify(derived)}`);
    if (ctxFails.length > 0) {
      console.log(`   CONTEXT FAIL: ${ctxFails.join("; ")}`);
    }

    let hits = 0;
    for (let i = 0; i < SAMPLES; i++) {
      const result = await runOnce(sc);
      if (!result) {
        console.log(`   sample ${i + 1}: NO RESPONSE (non-policy output)`);
        continue;
      }
      if (Object.keys(result.weights).length === 0) {
        console.log(`   sample ${i + 1}: POLICY VOID -> raw: ${result.raw}`);
        continue;
      }
      const display = Object.entries(result.weights)
        .map(([a, w]) => `${a}=${Math.round(w * 100)}%`)
        .join(" ");
      const ok = sc.pass(result.weights);
      if (ok) hits++;
      console.log(`   sample ${i + 1}: ${display} -> ${ok ? "PASS" : "fail"}`);
    }
    const ctxOk = ctxFails.length === 0;
    const spotOk = ctxOk && hits >= Math.ceil(SAMPLES / 2);
    if (spotOk) spotPasses++;
    console.log(
      `   verdict: ${spotOk ? "PASS" : "FAIL"} (${hits}/${SAMPLES} samples, criteria: ${sc.passDescription})\n`,
    );
  }
  const allOk = spotPasses === scenarios.length;
  console.log(
    `SUMMARY: ${spotPasses}/${scenarios.length} spots passed -> ${allOk ? "PASS" : "FAIL"}`,
  );
  process.exit(allOk ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
