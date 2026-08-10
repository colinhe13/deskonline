// One-shot smoke: does the real LLM honor the fixed-sizing contract? Runs
// the production prompt against representative spots and audits the raw
// outputs (size tokens vs legacy amounts) plus the server-side resolution
// (legality, ladder membership, no oversized sizings).
//
// Usage: cd server && npx tsx scripts/sizing-smoke.ts
import { config } from "../src/config.js";
import { buildDecisionContext, buildSystemPrompt } from "../src/ai/prompt.js";
import { callLlm } from "../src/ai/llm.client.js";
import { normalizePolicyOptions } from "../src/ai/decision.js";
import { computeSizing } from "../src/ai/sizing.js";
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
    currentBet: 2,
    minRaise: 2,
    handNumber: 7,
    actionLog: [],
    ...overrides,
  };
}

const scenarios: Scenario[] = [
  {
    name: "preflop BTN 7s9s unopened",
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
      actionLog: ["folded around to BTN"],
    }),
    actions: [
      { type: "fold" },
      { type: "raise", min: 2, max: 150 },
      { type: "allin", amount: 150 },
    ],
  },
  {
    name: "preflop BB AQo facing 3BB open",
    state: baseState({
      currentBet: 6,
      pot: 9,
      players: [
        {
          ...baseState({}).players[0],
          cards: [card("A", "hearts"), card("Q", "clubs")],
          bet: 2,
          isBigBlind: true,
        },
        { ...baseState({}).players[1], bet: 6 },
      ],
      actionLog: ["u2 raises to 6"],
    }),
    actions: [
      { type: "fold" },
      { type: "call", amount: 4 },
      { type: "raise", min: 8, max: 150 },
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
    name: "river top pair facing half-pot bet",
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
          cards: [card("Q", "diamonds"), card("K", "clubs")],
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
];

function sizingCtxOf(state: GameState) {
  const me = state.players[0];
  return {
    phase: state.phase,
    pot: state.pot,
    bigBlind: state.bigBlind,
    currentBet: state.currentBet,
    playerBet: me.bet,
    chips: me.chips,
    minRaise: state.minRaise,
  };
}

async function main() {
  const REPS = 3;
  let decisions = 0;
  let raiseOptions = 0;
  let sizedRaises = 0;
  let legacyRaises = 0;
  let bareRaises = 0;
  let parseFailures = 0;
  let policyVoids = 0;
  const violations: string[] = [];

  console.info(
    `model=${config.aiModel} reps=${REPS} scenarios=${scenarios.length}`,
  );

  for (const sc of scenarios) {
    const ctx = sizingCtxOf(sc.state);
    const ladder = computeSizing(ctx);
    const ladderKey = new Set(ladder.map((o) => `${o.kind}:${o.amount}`));
    const context = JSON.stringify(buildDecisionContext(sc.state, "ai1"));
    for (let rep = 0; rep < REPS; rep++) {
      const raw = await callLlm(buildSystemPrompt(null), context, {
        temperature: config.aiDecisionTemperature,
        maxTokens: config.aiDecisionMaxTokens,
      });
      if (!raw) {
        parseFailures += 1;
        console.info(`[fail] ${sc.name} rep=${rep}: no response`);
        continue;
      }
      const rawStr = JSON.stringify(raw);
      const options = Array.isArray((raw as { options?: unknown }).options)
        ? (raw as { options: Record<string, unknown>[] }).options
        : null;
      if (options) {
        decisions += 1;
        const raises = options.filter((o) => {
          const a = String(o.action ?? "").toLowerCase();
          return a === "raise" || a === "bet";
        });
        for (const r of raises) {
          raiseOptions += 1;
          if (typeof r.size === "string" && r.size.trim()) sizedRaises += 1;
          else if (typeof r.amount === "number") legacyRaises += 1;
          else bareRaises += 1;
        }
        const normalized = normalizePolicyOptions(
          options as never,
          sc.actions,
          ctx,
        );
        if (!normalized) {
          policyVoids += 1;
          console.info(`[void] ${sc.name} rep=${rep}: ${rawStr}`);
          continue;
        }
        for (const o of normalized) {
          if (o.action !== "raise" && o.action !== "allin") continue;
          const kind = o.amount === ctx.chips ? "allin" : "raise";
          if (!ladderKey.has(`${kind}:${o.amount}`) && kind === "raise") {
            violations.push(
              `${sc.name} rep=${rep}: off-ladder ${o.action} ${o.amount}`,
            );
          }
          console.info(
            `[ok] ${sc.name} rep=${rep}: ${o.action}${o.size ? `:${o.size}` : ""}=${o.amount}`,
          );
        }
      } else {
        // Legacy single-action shape.
        decisions += 1;
        const single = raw as {
          action?: unknown;
          size?: unknown;
          amount?: unknown;
        };
        const validAction = [
          "fold",
          "check",
          "call",
          "raise",
          "allin",
        ].includes(String(single.action ?? "").toLowerCase());
        if (!validAction) {
          parseFailures += 1;
          console.info(`[fail] ${sc.name} rep=${rep}: ${rawStr}`);
          continue;
        }
        if (String(single.action).toLowerCase() === "raise") {
          raiseOptions += 1;
          if (typeof single.size === "string") sizedRaises += 1;
          else if (typeof single.amount === "number") legacyRaises += 1;
          else bareRaises += 1;
        }
        console.info(`[single] ${sc.name} rep=${rep}: ${rawStr}`);
      }
    }
  }

  console.info("\n=== sizing contract audit ===");
  console.info(
    `decisions=${decisions} parseFailures=${parseFailures} policyVoids=${policyVoids}`,
  );
  console.info(
    `raise options=${raiseOptions}: size-token=${sizedRaises} legacy-amount=${legacyRaises} bare=${bareRaises}`,
  );
  if (violations.length > 0) {
    console.info(`off-ladder resolutions: ${violations.length}`);
    for (const v of violations) console.info(`  ${v}`);
  } else {
    console.info("off-ladder resolutions: 0");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
