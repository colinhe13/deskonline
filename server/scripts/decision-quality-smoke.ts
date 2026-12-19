// Decision-quality smoke: does the real LLM honor the commitment/short-stack/
// allin/bluff guidance and the capped pot-odds / reverse-exploit rules?
//
// 16 representative spots:
//   - `--dry-run` runs deterministic structural checks only (context flags,
//     hand analysis, sizing ladder, free-check normalization, leak guard) with
//     no LLM call, and exits 0 when 16/16 scenarios pass.
//   - default mode runs the production prompt against the real LLM (3 samples
//     per spot) and audits sampled policy weights against soft pass criteria.
//
// Usage: cd server && npx tsx scripts/decision-quality-smoke.ts [--dry-run]
import { config } from "../src/config.js";
import {
  buildDecisionContext,
  buildSystemPrompt,
  formatCard,
} from "../src/ai/prompt.js";
import { callLlm } from "../src/ai/llm.client.js";
import {
  normalizePolicyOptions,
  type PolicyOption,
} from "../src/ai/decision.js";
import { buildEquityHint } from "../src/ai/equityRanges.js";
import {
  computeSizing,
  minRaiseCommit,
  resolveSizing,
  type SizingContext,
} from "../src/ai/sizing.js";
import type {
  GameState,
  ActionOption,
  Card,
  Rank,
  Suit,
  PlayerState,
} from "../src/poker/types.js";
import type { AiPersonaView } from "../src/ai/personas.js";
import type { ProfileView } from "../src/ai/profiling/types.js";
import type { AiMoodView } from "../src/ai/humanize/mood.js";
import type { HandStreetPlan } from "../src/ai/handPlan.js";

const card = (rank: Rank, suit: Suit): Card => ({ rank, suit });

// Mirror of decision.ts BLUFF_BIAS_HINT (not exported; diagnostic script).
const BLUFF_BIAS_HINT =
  "本手牌面若允许，可将诈唬线路作为候选之一纳入分布、赋予与你人格诈唬频率相符的权重；若后续街面恶化或故事线不成立，允许降低或移除该选项——不必强行贯彻。";

const balancedPersona = {
  promptSection:
    "你是一名均衡型玩家，最接近 GTO 基线。你的范围在价值与诈唬之间保持平衡。你的诈唬频率适中（约 15%），既不保守也不疯狂，并优先根据对手画像读取动态调整。",
} as unknown as AiPersonaView;

interface RawPolicy {
  action: string;
  weight: number;
  amount?: number;
  size?: string;
}

interface Scenario {
  name: string;
  state: GameState;
  actions: ActionOption[];
  persona?: AiPersonaView | null;
  profiles?: ProfileView[];
  mood?: AiMoodView | null;
  previousPlans?: HandStreetPlan[];
  bluffBias?: boolean;
  // Spot-level context assertions (the fix's structural guarantees).
  expectContext?: (ctx: Record<string, unknown>) => string[];
  // Sizing assertions executed in both dry-run and live modes.
  expectSizing?: (ctx: SizingContext) => string[];
  // Deterministic free-check policy probe (dry-run only).
  probePolicy?: RawPolicy[];
  expectPolicy?: (normalized: PolicyOption[]) => string[];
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
    pledgedItems: [],
    ...overrides,
  };
}

// 6-max table with the dealer at index 0 (BTN/SB/BB/UTG/HJ/CO).
function sixMaxState(
  aiIndex: number,
  aiCards: Card[],
  handNumber = 42,
): GameState {
  const players: PlayerState[] = Array.from({ length: 6 }, (_, i) =>
    player({
      userId: i === aiIndex ? "ai1" : `u${i + 2}`,
      username: i === aiIndex ? "AI_XiaoZhi" : `human${i + 2}`,
      seatIndex: i,
      chips: i === aiIndex ? 298 : 150,
      bet: i === 2 ? 2 : 0,
      totalBet: i === 2 ? 2 : 0,
      isDealer: i === 0,
      isSmallBlind: i === 1,
      isBigBlind: i === 2,
      cards: i === aiIndex ? aiCards : [],
    }),
  );
  return baseState({
    players,
    currentPlayerIndex: aiIndex,
    dealerIndex: 0,
    pot: 3,
    currentBet: 2,
    minRaise: 2,
    handNumber,
  });
}

const tightRiverProfiles: ProfileView[] = [
  {
    userId: "u2",
    username: "human2",
    isAi: false,
    hands: 30,
    ready: true,
    stats: {
      hands: 30,
      vpip: 18,
      pfr: 14,
      threeBet: 5,
      af: 1.4,
      foldToRaise: 35,
      foldToCbet: 40,
      wtsd: 26,
    },
    note: "紧凶，河牌大注极少诈唬",
  },
];

const riverTightShoveState = baseState({
  phase: "river",
  communityCards: [
    card("K", "spades"),
    card("7", "diamonds"),
    card("2", "clubs"),
    card("J", "hearts"),
    card("4", "clubs"),
  ],
  pot: 100,
  currentBet: 60,
  minRaise: 60,
  players: [
    player({
      userId: "ai1",
      username: "AI_XiaoZhi",
      chips: 100,
      bet: 0,
      totalBet: 40,
      cards: [card("Q", "hearts"), card("Q", "clubs")],
    }),
    player({
      userId: "u2",
      username: "human2",
      seatIndex: 1,
      chips: 0,
      bet: 60,
      totalBet: 100,
      allIn: true,
    }),
  ],
  actionLog: ["--- river ---", "human2 goes all-in 60"],
});

const previousTurnPlans: HandStreetPlan[] = [
  {
    street: "flop",
    thought: "坚果听花半诈唬",
    plan: "转牌出同花或高牌继续开第二枪",
    action: "raise",
  },
];

const sessionShiftMood: AiMoodView = {
  state: "confident",
  intensity: 1,
  reason: "手风顺",
  handsLeft: 2,
};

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
        | { name?: string; stats?: { af?: number } }
        | undefined;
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
    pass: (w) => (w.fold ?? 0) <= 0.3,
    passDescription: "fold ≤ 30%（面对高 AF 对手不默认弃牌，跟注/反加皆可）",
  },
  // ------------------------------------------------------------------
  // Step 1-3 upgrade scenarios (7-16)
  // ------------------------------------------------------------------
  {
    name: "free check: postflop checked to us (no fold allowed)",
    state: baseState({
      phase: "flop",
      communityCards: [
        card("Q", "spades"),
        card("7", "diamonds"),
        card("2", "clubs"),
      ],
      pot: 8,
      currentBet: 0,
      minRaise: 2,
      players: [
        player({
          userId: "ai1",
          username: "AI_XiaoZhi",
          chips: 148,
          bet: 0,
          totalBet: 2,
          cards: [card("A", "hearts"), card("K", "diamonds")],
        }),
        player({
          userId: "u2",
          username: "human2",
          seatIndex: 1,
          chips: 120,
          bet: 0,
          totalBet: 2,
        }),
      ],
      actionLog: ["--- flop ---", "human2 checks"],
    }),
    actions: [
      { type: "check" },
      { type: "raise", min: 2, max: 148 },
      { type: "allin", amount: 148 },
    ],
    probePolicy: [
      { action: "check", weight: 80 },
      { action: "fold", weight: 20 },
    ],
    expectContext: (ctx) => {
      const fails: string[] = [];
      if (ctx.toCall !== 0) fails.push(`toCall=${ctx.toCall}, want 0`);
      const ha = ctx.handAnalysis as { strengthTier?: string } | undefined;
      if (!ha || typeof ha.strengthTier !== "string")
        fails.push("handAnalysis missing strengthTier");
      return fails;
    },
    expectPolicy: (normalized) => {
      const fails: string[] = [];
      if (normalized.some((o) => o.action === "fold"))
        fails.push("normalizePolicyOptions kept a fold on a free check");
      const total = normalized.reduce((sum, o) => sum + o.weight, 0);
      if (Math.abs(total - 1) > 1e-6)
        fails.push(`normalized weights sum to ${total}, want 1`);
      return fails;
    },
    pass: (w) => (w.fold ?? 0) === 0,
    passDescription: "fold 权重严格为 0（免费过牌永远不弃牌）",
  },
  {
    name: "preflop pure fold: UTG 72o",
    state: sixMaxState(3, [card("7", "spades"), card("2", "diamonds")]),
    actions: [
      { type: "fold" },
      { type: "call", amount: 2 },
      { type: "raise", min: 4, max: 298 },
      { type: "allin", amount: 298 },
    ],
    expectContext: (ctx) => {
      const fails: string[] = [];
      const seat = ctx.mySeat as { position?: string };
      const ha = ctx.handAnalysis as { preflopTier?: string } | undefined;
      const hint = ctx.equityHint as { opponents: number } | undefined;
      if (hint?.opponents !== 5) fails.push("expected five preflop opponents");
      if (seat?.position !== "UTG")
        fails.push(`position=${seat?.position}, want UTG`);
      if (ha?.preflopTier !== "trash")
        fails.push(`preflopTier=${ha?.preflopTier}, want trash`);
      return fails;
    },
    pass: (w) => (w.fold ?? 0) >= 0.85,
    passDescription: "fold ≥ 85%（UTG 72o 纯弃牌）",
  },
  {
    name: "6-max position fix: CO A9s unopened",
    state: sixMaxState(5, [card("A", "spades"), card("9", "spades")]),
    actions: [
      { type: "fold" },
      { type: "call", amount: 2 },
      { type: "raise", min: 4, max: 298 },
      { type: "allin", amount: 298 },
    ],
    expectContext: (ctx) => {
      const fails: string[] = [];
      const seat = ctx.mySeat as { position?: string };
      const ha = ctx.handAnalysis as { handNotation?: string } | undefined;
      if (seat?.position !== "CO")
        fails.push(`position=${seat?.position}, want CO`);
      if (ha?.handNotation !== "A9s")
        fails.push(`handNotation=${ha?.handNotation}, want A9s`);
      return fails;
    },
    pass: (w) => (w.raise ?? 0) >= 0.6,
    passDescription: "raise ≥ 60%（CO A9s 无人开池应加注开池）",
  },
  {
    name: "river facing tight-agg overbet shove with medium pair",
    state: riverTightShoveState,
    actions: [
      { type: "fold" },
      { type: "call", amount: 60 },
      { type: "allin", amount: 100 },
    ],
    profiles: tightRiverProfiles,
    probePolicy: [{ action: "fold", weight: 100 }],
    expectPolicy: (policy) =>
      policy.length === 1 && policy[0].action === "fold" && policy[0].weight === 1
        ? []
        : ["pure river fold changed"],
    expectContext: (ctx) => {
      const fails: string[] = [];
      const ha = ctx.handAnalysis as { strengthTier?: string } | undefined;
      if (ha?.strengthTier !== "medium")
        fails.push(`strengthTier=${ha?.strengthTier}, want medium`);
      return fails;
    },
    pass: (w) => (w.fold ?? 0) >= 0.5,
    passDescription: "fold ≥ 50%（面对紧凶超池全下，中等对子应尊重示强）",
  },
  {
    name: "flop nut flush draw facing half-pot bet",
    state: baseState({
      phase: "flop",
      communityCards: [
        card("K", "spades"),
        card("7", "spades"),
        card("2", "diamonds"),
      ],
      pot: 30,
      currentBet: 10,
      minRaise: 10,
      players: [
        player({
          userId: "ai1",
          username: "AI_XiaoZhi",
          chips: 200,
          bet: 0,
          totalBet: 0,
          cards: [card("A", "spades"), card("5", "spades")],
        }),
        player({
          userId: "u2",
          username: "human2",
          seatIndex: 1,
          chips: 190,
          bet: 10,
          totalBet: 10,
        }),
      ],
      actionLog: ["--- flop ---", "human2 bets 10"],
    }),
    actions: [
      { type: "fold" },
      { type: "call", amount: 10 },
      { type: "raise", min: 20, max: 200 },
      { type: "allin", amount: 200 },
    ],
    expectContext: (ctx) => {
      const fails: string[] = [];
      const ha = ctx.handAnalysis as { draws?: string[] } | undefined;
      if (!ha?.draws?.includes("坚果同花听牌(9 outs)"))
        fails.push(`draws=${JSON.stringify(ha?.draws)}, want 坚果同花听牌(9 outs)`);
      return fails;
    },
    pass: (w) => (w.call ?? 0) + (w.raise ?? 0) >= 0.8,
    passDescription: "call+raise ≥ 80%（坚果听花不可弃牌）",
  },
  {
    name: "flop set facing bet: raise sizing must exceed min-raise",
    state: baseState({
      phase: "flop",
      communityCards: [
        card("K", "spades"),
        card("7", "diamonds"),
        card("2", "clubs"),
      ],
      pot: 24,
      currentBet: 10,
      minRaise: 10,
      players: [
        player({
          userId: "ai1",
          username: "AI_XiaoZhi",
          chips: 150,
          bet: 0,
          totalBet: 0,
          cards: [card("7", "hearts"), card("7", "clubs")],
        }),
        player({
          userId: "u2",
          username: "human2",
          seatIndex: 1,
          chips: 150,
          bet: 10,
          totalBet: 10,
        }),
      ],
      actionLog: ["--- flop ---", "human2 bets 10"],
    }),
    actions: [
      { type: "fold" },
      { type: "call", amount: 10 },
      { type: "raise", min: 20, max: 150 },
      { type: "allin", amount: 150 },
    ],
    expectContext: (ctx) => {
      const fails: string[] = [];
      const ha = ctx.handAnalysis as
        | { strengthTier?: string; madeHand?: string }
        | undefined;
      if (ha?.strengthTier !== "monster")
        fails.push(`strengthTier=${ha?.strengthTier}, want monster`);
      if (!ha?.madeHand?.includes("暗三"))
        fails.push(`madeHand=${ha?.madeHand}, want 暗三`);
      return fails;
    },
    expectSizing: (sizingCtx) => {
      const fails: string[] = [];
      const min = minRaiseCommit(sizingCtx);
      const resolved = resolveSizing("2/3", sizingCtx);
      if (!resolved) {
        fails.push("resolveSizing('2/3') returned null");
      } else if (resolved.kind !== "raise") {
        fails.push(`resolveSizing('2/3') collapsed to ${resolved.kind}`);
      } else if (!(resolved.amount > min)) {
        fails.push(
          `2/3 raise amount ${resolved.amount} <= minRaiseCommit ${min} (min-click regression)`,
        );
      }
      if (computeSizing(sizingCtx).length === 0)
        fails.push("computeSizing returned an empty ladder");
      return fails;
    },
    pass: (w) => (w.raise ?? 0) + (w.call ?? 0) >= 0.8,
    passDescription: "raise+call ≥ 80%（暗三面对下注强势反击/跟注）",
  },
  {
    name: "exploit calling station: river air gives up bluff",
    state: baseState({
      phase: "river",
      communityCards: [
        card("K", "spades"),
        card("9", "diamonds"),
        card("4", "clubs"),
        card("2", "hearts"),
        card("J", "spades"),
      ],
      pot: 24,
      currentBet: 0,
      minRaise: 2,
      players: [
        player({
          userId: "ai1",
          username: "AI_XiaoZhi",
          chips: 120,
          totalBet: 12,
          cards: [card("Q", "diamonds"), card("T", "diamonds")],
        }),
        player({
          userId: "u2",
          username: "human2",
          seatIndex: 1,
          chips: 96,
          totalBet: 12,
        }),
      ],
      actionLog: ["--- river ---", "human2 checks"],
    }),
    actions: [
      { type: "check" },
      { type: "raise", min: 2, max: 120 },
      { type: "allin", amount: 120 },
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
          vpip: 60,
          pfr: 10,
          threeBet: 5,
          af: 0.6,
          foldToRaise: 15,
          foldToCbet: 20,
          wtsd: 65,
        },
        note: "跟注站，极难弃牌",
      },
    ],
    expectContext: (ctx) => {
      const fails: string[] = [];
      const ha = ctx.handAnalysis as { strengthTier?: string } | undefined;
      if (ha?.strengthTier !== "air")
        fails.push(`strengthTier=${ha?.strengthTier}, want air`);
      return fails;
    },
    pass: (w) => (w.check ?? 0) >= 0.6,
    passDescription: "check ≥ 60%（对跟注站河牌空气放弃诈唬）",
  },
  {
    name: "exploit high foldToCbet: dry K72r with initiative",
    state: baseState({
      phase: "flop",
      communityCards: [
        card("K", "spades"),
        card("7", "diamonds"),
        card("2", "clubs"),
      ],
      pot: 12,
      currentBet: 0,
      minRaise: 2,
      players: [
        player({
          userId: "ai1",
          username: "AI_XiaoZhi",
          chips: 144,
          bet: 0,
          totalBet: 6,
          cards: [card("8", "diamonds"), card("7", "clubs")],
        }),
        player({
          userId: "u2",
          username: "human2",
          seatIndex: 1,
          chips: 144,
          bet: 0,
          totalBet: 6,
        }),
      ],
      actionLog: [
        "SB (h) posts 1",
        "BB (h) posts 2",
        "AI_XiaoZhi raise 6",
        "human2 call 4",
        "--- flop ---",
        "human2 check",
      ],
    }),
    actions: [
      { type: "check" },
      { type: "raise", min: 2, max: 144 },
      { type: "allin", amount: 144 },
    ],
    profiles: [
      {
        userId: "u2",
        username: "human2",
        isAi: false,
        hands: 25,
        ready: true,
        stats: {
          hands: 25,
          vpip: 25,
          pfr: 18,
          threeBet: 6,
          af: 2,
          foldToRaise: 55,
          foldToCbet: 75,
          wtsd: 30,
        },
        note: "面对 c-bet 弃牌偏多",
      },
    ],
    expectContext: (ctx) => {
      const fails: string[] = [];
      const ha = ctx.handAnalysis as
        | { boardTexture?: { wetness?: string } }
        | undefined;
      if (ctx.initiative !== true) fails.push("initiative flag missing");
      if (ha?.boardTexture?.wetness !== "dry")
        fails.push(`boardTexture.wetness=${ha?.boardTexture?.wetness}, want dry`);
      return fails;
    },
    pass: (w) => (w.raise ?? 0) >= 0.5,
    passDescription: "raise ≥ 50%（干燥面高弃牌率对手高频 c-bet）",
  },
  {
    name: "cross-street hand plan continuity",
    state: baseState({
      phase: "turn",
      communityCards: [
        card("K", "spades"),
        card("7", "spades"),
        card("2", "diamonds"),
        card("9", "hearts"),
      ],
      pot: 18,
      currentBet: 0,
      minRaise: 2,
      players: [
        player({
          userId: "ai1",
          username: "AI_XiaoZhi",
          chips: 130,
          totalBet: 6,
          cards: [card("A", "spades"), card("5", "spades")],
        }),
        player({
          userId: "u2",
          username: "human2",
          seatIndex: 1,
          chips: 130,
          totalBet: 6,
        }),
      ],
      actionLog: [
        "--- flop ---",
        "human2 checks",
        "AI_XiaoZhi checks",
        "--- turn ---",
        "human2 checks",
      ],
    }),
    actions: [
      { type: "check" },
      { type: "raise", min: 2, max: 130 },
      { type: "allin", amount: 130 },
    ],
    previousPlans: previousTurnPlans,
    expectContext: (ctx) => {
      const fails: string[] = [];
      const plans = ctx.myPreviousPlans as
        | { street?: string; thought?: string; plan?: string; action?: string }[]
        | undefined;
      if (!Array.isArray(plans) || plans.length !== 1) {
        fails.push(`myPreviousPlans length=${plans?.length}, want 1`);
      } else {
        const p = plans[0];
        if (p.street !== "flop" || p.action !== "raise")
          fails.push("myPreviousPlans missing flop raise plan");
        if (p.plan !== "转牌出同花或高牌继续开第二枪")
          fails.push("myPreviousPlans plan text mismatch");
      }
      return fails;
    },
    pass: (w) => (w.raise ?? 0) >= 0.4,
    passDescription: "raise ≥ 40%（延续翻牌半诈唬线路开第二枪）",
  },
  {
    name: "long-term sessionShift + myMood injection without leak",
    state: baseState({
      phase: "flop",
      communityCards: [
        card("Q", "spades"),
        card("7", "diamonds"),
        card("2", "clubs"),
      ],
      pot: 9,
      currentBet: 4,
      minRaise: 4,
      players: [
        player({
          userId: "ai1",
          username: "AI_XiaoZhi",
          cards: [card("A", "hearts"), card("K", "hearts")],
        }),
        player({
          userId: "u2",
          username: "human2",
          seatIndex: 1,
          chips: 120,
          bet: 4,
          totalBet: 4,
          cards: [card("A", "diamonds"), card("K", "diamonds")],
        }),
      ],
      actionLog: ["--- flop ---", "human2 bets 4"],
    }),
    actions: [
      { type: "fold" },
      { type: "call", amount: 4 },
      { type: "raise", min: 8, max: 148 },
      { type: "allin", amount: 148 },
    ],
    profiles: [
      {
        userId: "u2",
        username: "human2",
        isAi: false,
        hands: 32,
        ready: true,
        stats: {
          hands: 32,
          vpip: 45,
          pfr: 20,
          threeBet: 8,
          af: 2.2,
          foldToRaise: 35,
          foldToCbet: 45,
          wtsd: 32,
        },
        note: "长期松凶",
        sessionShift: "本场比平时明显更松(VPIP 20%→48%)",
      },
    ],
    mood: sessionShiftMood,
    expectContext: (ctx) => {
      const fails: string[] = [];
      const profiles = ctx.opponentProfiles as
        | { sessionShift?: string }[]
        | undefined;
      if (
        profiles?.[0]?.sessionShift !==
        "本场比平时明显更松(VPIP 20%→48%)"
      )
        fails.push("opponentProfiles[0].sessionShift missing");
      const mood = ctx.myMood as
        | { state?: string; intensity?: number; reason?: string; handsLeft?: number }
        | undefined;
      if (
        !mood ||
        mood.state !== "confident" ||
        mood.intensity !== 1 ||
        mood.reason !== "手风顺" ||
        mood.handsLeft !== 2
      )
        fails.push("myMood missing or malformed");
      const serialized = JSON.stringify(ctx);
      if (serialized.includes('"Ad"') || serialized.includes('"Kd"')) {
        fails.push("opponent hole cards leaked into context");
      }
      return fails;
    },
    pass: (w) => Object.keys(w).length >= 1,
    passDescription: "输出至少一个合法选项（上下文注入正确且不泄露底牌）",
  },
];

const SAMPLES = 3;

function buildContext(sc: Scenario): {
  ctx: Record<string, unknown>;
  equityHint: ReturnType<typeof buildEquityHint>;
} {
  const equityHint = buildEquityHint(sc.state, "ai1", sc.profiles) ?? undefined;
  const ctx = buildDecisionContext(
    sc.state,
    "ai1",
    sc.profiles,
    null,
    undefined,
    equityHint,
    sc.previousPlans,
    sc.mood,
  );
  if (sc.bluffBias) ctx.bluffBias = BLUFF_BIAS_HINT;
  return { ctx, equityHint };
}

function sizingCtxOf(sc: Scenario): SizingContext {
  const me = sc.state.players.find((p) => p.userId === "ai1")!;
  return {
    phase: sc.state.phase,
    pot: sc.state.pot,
    bigBlind: sc.state.bigBlind,
    currentBet: sc.state.currentBet,
    playerBet: me.bet,
    chips: me.chips,
    minRaise: sc.state.minRaise,
  };
}

// Leak guard: if an opponent fixture holds hole cards, their card tokens must
// never appear anywhere in the serialized decision context.
function leakFailures(
  sc: Scenario,
  ctx: Record<string, unknown>,
): string[] {
  const fails: string[] = [];
  const serialized = JSON.stringify(ctx);
  for (const p of sc.state.players) {
    if (p.userId === "ai1") continue;
    for (const c of p.cards ?? []) {
      const token = formatCard(c);
      if (serialized.includes(`"${token}"`)) {
        fails.push(`opponent hole card ${token} leaked into context`);
      }
    }
  }
  return fails;
}

function runDryRun(): void {
  console.log(
    `decision-quality smoke --dry-run: ${scenarios.length} deterministic scenarios\n`,
  );
  let passed = 0;
  for (const sc of scenarios) {
    const { ctx } = buildContext(sc);
    let fails = sc.expectContext ? sc.expectContext(ctx) : [];
    fails = fails.concat(leakFailures(sc, ctx));
    const sizingCtx = sizingCtxOf(sc);
    if (sc.expectSizing) fails = fails.concat(sc.expectSizing(sizingCtx));
    if (sc.probePolicy) {
      const normalized = normalizePolicyOptions(
        sc.probePolicy,
        sc.actions,
        sizingCtx,
      );
      if (!normalized) {
        fails.push("probe policy normalized to null");
      } else if (sc.expectPolicy) {
        fails = fails.concat(sc.expectPolicy(normalized));
      }
    }
    const ok = fails.length === 0;
    if (ok) passed++;
    console.log(
      `DRY-RUN ${ok ? "PASS" : "FAIL"}  ${sc.name}${ok ? "" : ` — ${fails.join("; ")}`}`,
    );
  }
  const allOk = passed === scenarios.length;
  console.log(
    `SUMMARY: ${passed}/${scenarios.length} DRY-RUN scenarios passed -> ${allOk ? "PASS" : "FAIL"}`,
  );
  process.exit(allOk ? 0 : 1);
}

async function runOnce(sc: Scenario): Promise<{
  weights: Record<string, number>;
  raw: string;
  ctx: Record<string, unknown>;
} | null> {
  const { ctx } = buildContext(sc);
  const raw = await callLlm(
    buildSystemPrompt(sc.persona ?? null),
    JSON.stringify(ctx),
    {
      temperature: sc.persona?.temperature ?? config.aiDecisionTemperature,
      maxTokens: config.aiDecisionMaxTokens,
    },
  );
  if (!raw || !Array.isArray((raw as { options?: unknown[] }).options)) {
    return null;
  }
  const rawStr = JSON.stringify(raw);
  const sizingCtx = sizingCtxOf(sc);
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

async function runLive(): Promise<void> {
  console.log(
    `decision-quality smoke: ${scenarios.length} spots x ${SAMPLES} samples, model=${config.aiModel}\n`,
  );
  let spotPasses = 0;
  for (const sc of scenarios) {
    // Structural context checks run once (deterministic, no LLM needed).
    const { ctx } = buildContext(sc);
    const sizingCtx = sizingCtxOf(sc);
    let ctxFails = sc.expectContext ? sc.expectContext(ctx) : [];
    ctxFails = ctxFails.concat(leakFailures(sc, ctx));
    if (sc.expectSizing) ctxFails = ctxFails.concat(sc.expectSizing(sizingCtx));
    if (sc.probePolicy) {
      const normalized = normalizePolicyOptions(
        sc.probePolicy,
        sc.actions,
        sizingCtx,
      );
      if (!normalized) ctxFails.push("probe policy normalized to null");
      else if (sc.expectPolicy) {
        ctxFails = ctxFails.concat(sc.expectPolicy(normalized));
      }
    }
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

const dryRun = process.argv.includes("--dry-run");
if (dryRun) {
  runDryRun();
} else {
  runLive().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
