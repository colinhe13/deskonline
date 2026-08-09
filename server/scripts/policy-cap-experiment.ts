// One-shot experiment: how does the 85% single-option weight cap change the
// distributions the real LLM actually emits? Runs the production policy
// prompt against diverse situations, collects raw weights, then simulates
// sampling under three cap policies (none / 90% / 85%).
//
// Usage: cd server && npx tsx scripts/policy-cap-experiment.ts
import { config } from "../src/config.js";
import { buildDecisionContext, buildSystemPrompt } from "../src/ai/prompt.js";
import { callLlm } from "../src/ai/llm.client.js";
import type {
  GameState,
  ActionOption,
  Card,
  Rank,
  Suit,
} from "../src/poker/types.js";

const card = (rank: Rank, suit: Suit): Card => ({ rank, suit });

interface Scenario {
  name: string;
  state: GameState;
  actions: ActionOption[];
}

function baseState(overrides: Partial<GameState>): GameState {
  const p = {
    seatIndex: 0,
    chips: 150,
    bet: 0,
    totalBet: 0,
    folded: false,
    allIn: false,
    hasActed: false,
    cards: [] as Card[],
    isDealer: false,
    isSmallBlind: false,
    isBigBlind: false,
    cardsRevealed: false,
  };
  return {
    phase: "preflop",
    communityCards: [],
    pot: 3,
    sidePots: [],
    players: [
      { ...p, userId: "ai1", username: "AI_XiaoZhi" },
      { ...p, userId: "u2", username: "human2", seatIndex: 1 },
    ],
    currentPlayerIndex: 0,
    dealerIndex: 0,
    smallBlind: 1,
    bigBlind: 2,
    currentBet: 0,
    minRaise: 2,
    handNumber: 7,
    actionLog: [],
    ...overrides,
  };
}

const scenarios: Scenario[] = [
  {
    name: "preflop BTN marginal 7s9s, unopened",
    state: baseState({
      players: [
        {
          ...baseState({}).players[0],
          cards: [card("7", "spades"), card("9", "spades")],
          isDealer: true,
        },
        { ...baseState({}).players[1], folded: true },
      ],
      dealerIndex: 0,
      actionLog: ["u2 checks-fold around to BTN"],
    }),
    actions: [
      { type: "fold" },
      { type: "call", amount: 2 },
      { type: "raise", min: 5, max: 150 },
      { type: "allin", amount: 150 },
    ],
  },
  {
    name: "preflop BB AQo facing 2.5x open",
    state: baseState({
      currentBet: 5,
      pot: 8,
      players: [
        {
          ...baseState({}).players[0],
          cards: [card("A", "hearts"), card("Q", "clubs")],
          bet: 2,
          isBigBlind: true,
        },
        { ...baseState({}).players[1], bet: 5 },
      ],
      actionLog: ["u2 raises to 5"],
    }),
    actions: [
      { type: "fold" },
      { type: "call", amount: 3 },
      { type: "raise", min: 13, max: 150 },
      { type: "allin", amount: 150 },
    ],
  },
  {
    name: "flop flush draw facing half-pot bet",
    state: baseState({
      phase: "flop",
      communityCards: [
        card("K", "spades"),
        card("7", "spades"),
        card("2", "diamonds"),
      ],
      pot: 18,
      currentBet: 9,
      minRaise: 9,
      players: [
        {
          ...baseState({}).players[0],
          cards: [card("A", "spades"), card("5", "spades")],
        },
        { ...baseState({}).players[1], bet: 9 },
      ],
      actionLog: ["--- flop ---", "u2 bets 9"],
    }),
    actions: [
      { type: "fold" },
      { type: "call", amount: 9 },
      { type: "raise", min: 18, max: 150 },
      { type: "allin", amount: 150 },
    ],
  },
  {
    name: "river middle pair facing half-pot bet",
    state: baseState({
      phase: "river",
      communityCards: [
        card("Q", "hearts"),
        card("9", "diamonds"),
        card("4", "clubs"),
        card("2", "hearts"),
        card("J", "clubs"),
      ],
      pot: 40,
      currentBet: 20,
      minRaise: 20,
      players: [
        {
          ...baseState({}).players[0],
          cards: [card("Q", "diamonds"), card("8", "clubs")],
        },
        { ...baseState({}).players[1], bet: 20 },
      ],
      actionLog: ["--- river ---", "u2 bets 20"],
    }),
    actions: [
      { type: "fold" },
      { type: "call", amount: 20 },
      { type: "raise", min: 40, max: 150 },
      { type: "allin", amount: 150 },
    ],
  },
  {
    name: "river missed draw facing pot-size bet (bluff-catch spot)",
    state: baseState({
      phase: "river",
      communityCards: [
        card("K", "spades"),
        card("7", "spades"),
        card("2", "diamonds"),
        card("9", "hearts"),
        card("3", "clubs"),
      ],
      pot: 60,
      currentBet: 60,
      minRaise: 60,
      players: [
        {
          ...baseState({}).players[0],
          cards: [card("A", "spades"), card("5", "spades")],
          chips: 130,
        },
        { ...baseState({}).players[1], bet: 60 },
      ],
      actionLog: ["--- river ---", "u2 bets 60"],
    }),
    actions: [
      { type: "fold" },
      { type: "call", amount: 60 },
      { type: "allin", amount: 130 },
    ],
  },
  {
    name: "flop top pair top kicker, checked to us",
    state: baseState({
      phase: "flop",
      communityCards: [
        card("A", "hearts"),
        card("8", "diamonds"),
        card("3", "clubs"),
      ],
      pot: 10,
      players: [
        {
          ...baseState({}).players[0],
          cards: [card("A", "diamonds"), card("K", "hearts")],
        },
        { ...baseState({}).players[1] },
      ],
      actionLog: ["--- flop ---", "u2 checks"],
    }),
    actions: [
      { type: "check" },
      { type: "raise", min: 2, max: 150 },
      { type: "allin", amount: 150 },
    ],
  },
];

// Mirrors decision.ts normalizePolicyOptions with a parameterized cap;
// legality/alias/clamp behavior is identical, only the cap differs.
function normalize(
  rawOptions: { action: string; weight: number; amount?: number }[],
  actions: ActionOption[],
  cap: number,
): { action: string; weight: number; amount?: number }[] | null {
  const legal: { action: string; rawWeight: number; amount?: number }[] = [];
  for (const raw of rawOptions) {
    const lowered = raw.action.trim().toLowerCase();
    const action =
      lowered === "bet"
        ? "raise"
        : lowered.replace(/[-_]/g, "") === "allin" ||
            lowered === "all-in" ||
            lowered === "all_in"
          ? "allin"
          : lowered;
    let amount = raw.amount;
    if (action === "raise") {
      const opt = actions.find((a) => a.type === "raise");
      if (!opt) continue;
      const lo = opt.min ?? 0;
      const hi = opt.max ?? lo;
      amount =
        amount === undefined || !Number.isFinite(amount)
          ? lo
          : Math.min(Math.max(Math.round(amount), lo), hi);
    } else if (action === "allin") {
      amount = actions.find((a) => a.type === "allin")?.amount;
    }
    const allowed = actions.some((a) => {
      if (a.type !== action) return false;
      if (action === "raise" || action === "allin") {
        if (amount === undefined || amount < 0) return false;
        if (action === "allin" && amount === 0) return false;
        if (a.min !== undefined && amount < a.min) return false;
        if (a.max !== undefined && amount > a.max) return false;
      }
      return true;
    });
    if (!allowed) continue;
    legal.push({ action, rawWeight: raw.weight, amount });
  }
  if (legal.length < 2) return null;
  const total = legal.reduce((s, o) => s + o.rawWeight, 0);
  if (total <= 0 || !Number.isFinite(total)) return null;
  let probs = legal.map((o) => o.rawWeight / total);
  if (cap < 1) {
    for (let pass = 0; pass < 8; pass++) {
      const excess = probs.reduce((s, w) => s + Math.max(0, w - cap), 0);
      if (excess <= 1e-9) break;
      const underTotal = probs.reduce((s, w) => s + (w < cap ? w : 0), 0);
      probs = probs.map((w) =>
        w >= cap
          ? cap
          : w +
            (underTotal > 0
              ? (w / underTotal) * excess
              : excess / probs.length),
      );
    }
  }
  return legal.map((o, i) => ({
    action: o.action,
    weight: probs[i],
    amount: o.amount,
  }));
}

function entropy(dist: number[]): number {
  return -dist.reduce((s, p) => (p > 0 ? s + p * Math.log2(p) : s), 0);
}

async function main() {
  const REPS = 5;
  const caps: { label: string; cap: number }[] = [
    { label: "no-cap", cap: 1 },
    { label: "cap-90", cap: 0.9 },
    { label: "cap-85", cap: 0.85 },
  ];
  const rows: {
    scenario: string;
    raw: string;
    rawTop: number;
    perCap: Record<string, { top: number; entropy: number }>;
  }[] = [];

  console.info(
    `model=${config.aiModel} temperature=0.8 reps=${REPS} scenarios=${scenarios.length}`,
  );

  for (const sc of scenarios) {
    const context = JSON.stringify(buildDecisionContext(sc.state, "ai1"));
    for (let rep = 0; rep < REPS; rep++) {
      const raw = await callLlm(buildSystemPrompt(null), context, {
        temperature: 0.8,
        maxTokens: 350,
      });
      const options = Array.isArray(
        (raw as { options?: unknown } | null)?.options,
      )
        ? (
            raw as {
              options: { action: string; weight: number; amount?: number }[];
            }
          ).options
        : null;
      if (!options) {
        console.info(
          `[skip] ${sc.name} rep=${rep} no valid options: ${JSON.stringify(raw)}`,
        );
        continue;
      }
      const base = normalize(options, sc.actions, 1);
      if (!base) {
        console.info(
          `[skip] ${sc.name} rep=${rep} <2 legal options: ${JSON.stringify(options)}`,
        );
        continue;
      }
      const rawTop = Math.max(...base.map((o) => o.weight));
      const perCap: Record<string, { top: number; entropy: number }> = {};
      for (const { label, cap } of caps) {
        const dist = normalize(options, sc.actions, cap)!;
        perCap[label] = {
          top: Math.max(...dist.map((o) => o.weight)),
          entropy: entropy(dist.map((o) => o.weight)),
        };
      }
      rows.push({
        scenario: sc.name,
        raw: options.map((o) => `${o.action}=${o.weight}`).join(" "),
        rawTop,
        perCap,
      });
      console.info(
        `[raw] ${sc.name} rep=${rep}: ${options
          .map((o) => `${o.action}=${o.weight}`)
          .join(" ")}`,
      );
    }
  }

  const n = rows.length;
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  console.info("\n=== aggregate over " + n + " valid distributions ===");
  console.info(
    `raw top-weight: mean=${(avg(rows.map((r) => r.rawTop)) * 100).toFixed(1)}%`,
  );
  console.info(
    `raw distributions with top weight >85%: ${rows.filter((r) => r.rawTop > 0.85).length}/${n}; >90%: ${rows.filter((r) => r.rawTop > 0.9).length}/${n}; >95%: ${rows.filter((r) => r.rawTop > 0.95).length}/${n}`,
  );
  for (const { label } of caps) {
    const tops = rows.map((r) => r.perCap[label].top);
    const ents = rows.map((r) => r.perCap[label].entropy);
    console.info(
      `${label}: mean top-weight=${(avg(tops) * 100).toFixed(1)}% mean entropy=${avg(ents).toFixed(3)} bits (2-option max=1 bit)`,
    );
  }
  const twoOption = rows.filter((r) => r.raw.split(" ").length === 2);
  if (twoOption.length > 0) {
    console.info(
      `\n2-option spots (${twoOption.length}): minority-line sample chance mean ` +
        `no-cap=${(avg(twoOption.map((r) => 1 - r.perCap["no-cap"].top)) * 100).toFixed(1)}% ` +
        `cap-90=${(avg(twoOption.map((r) => 1 - r.perCap["cap-90"].top)) * 100).toFixed(1)}% ` +
        `cap-85=${(avg(twoOption.map((r) => 1 - r.perCap["cap-85"].top)) * 100).toFixed(1)}%`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
