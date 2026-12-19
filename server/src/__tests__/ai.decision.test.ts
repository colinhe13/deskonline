import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../config.js", () => ({
  config: {
    aiTimeoutMs: 10,
    aiPolicyEnabled: true,
    aiDecisionTemperature: 0.8,
    aiDecisionMaxTokens: 480,
    aiEquityDecisionIterations: 10,
  },
}));

vi.mock("../ai/llm.client.js", () => ({
  callLlm: vi.fn(),
}));

import {
  decideAiAction,
  fallbackAction,
  normalizePolicyOptions,
  samplePolicyOption,
  setAiDecisionRngForTests,
  setAiPolicySampleRngForTests,
  POLICY_MAX_SINGLE_WEIGHT,
} from "../ai/decision.js";
import { callLlm } from "../ai/llm.client.js";
import { config } from "../config.js";
import { bindUserPersona, resetPersonasForTests } from "../ai/personas.js";
import {
  clearAllHandPlansForTests,
  getHandPlans,
} from "../ai/handPlan.js";
import type { GameState, ActionOption } from "../poker/types.js";
import type { SizingContext } from "../ai/sizing.js";
import { getAvailableActions } from "../poker/actions.js";
import * as equityRanges from "../ai/equityRanges.js";

function state(): GameState {
  const base = {
    seatIndex: 0,
    chips: 100,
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
  };
  return {
    phase: "preflop",
    communityCards: [],
    pot: 3,
    sidePots: [],
    players: [
      { ...base, userId: "ai1", username: "AI_XiaoZhi", cards: [] },
      { ...base, userId: "u2", username: "h2", seatIndex: 1 },
    ],
    currentPlayerIndex: 0,
    dealerIndex: 0,
    smallBlind: 1,
    bigBlind: 2,
    currentBet: 2,
    minRaise: 2,
    handNumber: 1,
    actionLog: [],
  };
}

// Mirrors the SizingContext decideAiAction builds for the acting player.
function sizingCtxOf(s: GameState = state()): SizingContext {
  const me = s.players[0];
  return {
    phase: s.phase,
    pot: s.pot,
    bigBlind: s.bigBlind,
    currentBet: s.currentBet,
    playerBet: me.bet,
    chips: me.chips,
    minRaise: s.minRaise,
  };
}

const withCheck: ActionOption[] = [
  { type: "check" },
  { type: "fold" },
  { type: "raise", min: 2, max: 100 },
  { type: "allin", amount: 100 },
];

const noCheck: ActionOption[] = [
  { type: "fold" },
  { type: "call", amount: 4 },
  { type: "raise", min: 8, max: 100 },
  { type: "allin", amount: 100 },
];

describe("fallbackAction", () => {
  it("checks when check is available", () => {
    expect(fallbackAction(withCheck)).toEqual({ action: "check" });
  });

  it("folds when check is unavailable", () => {
    expect(fallbackAction(noCheck)).toEqual({ action: "fold" });
  });
});

describe("normalizePolicyOptions", () => {
  it("normalizes weights into probabilities", () => {
    const opts = normalizePolicyOptions(
      [
        { action: "call", weight: 3 },
        { action: "fold", weight: 1 },
      ],
      noCheck,
      sizingCtxOf(),
    );
    expect(opts).not.toBeNull();
    expect(opts![0]).toMatchObject({ action: "call", weight: 0.75 });
    expect(opts![1]).toMatchObject({ action: "fold", weight: 0.25 });
  });

  it("normalizes odd weight scales (not summing to 100)", () => {
    const opts = normalizePolicyOptions(
      [
        { action: "call", weight: 3 },
        { action: "fold", weight: 7 },
      ],
      noCheck,
      sizingCtxOf(),
    );
    expect(opts).not.toBeNull();
    expect(opts![0].weight).toBeCloseTo(0.3, 6);
    expect(opts![1].weight).toBeCloseTo(0.7, 6);
  });

  it("filters fold out of a free-check spot (toCall === 0)", () => {
    const opts = normalizePolicyOptions(
      [
        { action: "fold", weight: 40 },
        { action: "check", weight: 60 },
      ],
      withCheck,
      sizingCtxOf(),
    );
    // fold is filtered; check survives alone and is rescued.
    expect(opts).toEqual([
      { action: "check", weight: 1, amount: undefined, size: undefined },
    ]);
  });

  it("keeps a pure-strategy weight intact (no 85% cap)", () => {
    const opts = normalizePolicyOptions(
      [
        { action: "check", weight: 1 },
        { action: "raise", weight: 1e-9, size: "2.5x" },
      ],
      withCheck,
      sizingCtxOf(),
    );
    expect(opts).not.toBeNull();
    const byAction = Object.fromEntries(opts!.map((o) => [o.action, o.weight]));
    expect(byAction.check).toBeCloseTo(1, 6);
    expect(byAction.raise).toBeGreaterThan(0);
    expect(POLICY_MAX_SINGLE_WEIGHT).toBe(1);
  });

  it("normalizes a dominant option without capping (90/6/4 intent preserved)", () => {
    const opts = normalizePolicyOptions(
      [
        { action: "fold", weight: 90 },
        { action: "call", weight: 6 },
        { action: "raise", weight: 4, size: "4x" },
      ],
      noCheck,
      sizingCtxOf(),
    );
    expect(opts).not.toBeNull();
    const byAction = Object.fromEntries(opts!.map((o) => [o.action, o.weight]));
    expect(byAction.fold).toBeCloseTo(0.9, 6);
    expect(byAction.call).toBeCloseTo(0.06, 6);
    expect(byAction.raise).toBeCloseTo(0.04, 6);
    expect(opts!.reduce((s, o) => s + o.weight, 0)).toBeCloseTo(1, 6);
    const raise = opts!.find((o) => o.action === "raise");
    expect(raise).toMatchObject({ amount: 8, size: "4x" });
  });

  it("preserves extreme imbalance (95/5) instead of redistributing", () => {
    const opts = normalizePolicyOptions(
      [
        { action: "fold", weight: 95 },
        { action: "call", weight: 5 },
      ],
      noCheck,
      sizingCtxOf(),
    );
    expect(opts).not.toBeNull();
    expect(opts![0].weight).toBeCloseTo(0.95, 6);
    expect(opts![1].weight).toBeCloseTo(0.05, 6);
    expect(opts!.reduce((s, o) => s + o.weight, 0)).toBeCloseTo(1, 6);
  });

  it("drops illegal options and renormalizes the survivors", () => {
    // check is unavailable in noCheck; fold/call survive.
    const opts = normalizePolicyOptions(
      [
        { action: "check", weight: 50 },
        { action: "fold", weight: 30 },
        { action: "call", weight: 20 },
      ],
      noCheck,
      sizingCtxOf(),
    );
    expect(opts).not.toBeNull();
    expect(opts!.map((o) => o.action)).toEqual(["fold", "call"]);
    expect(opts![0].weight).toBeCloseTo(0.6, 6);
    expect(opts![1].weight).toBeCloseTo(0.4, 6);
  });

  it("rescues a single surviving option instead of voiding the policy", () => {
    const single = normalizePolicyOptions(
      [{ action: "fold", weight: 100 }],
      noCheck,
      sizingCtxOf(),
    );
    expect(single).toEqual([
      { action: "fold", weight: 1, amount: undefined, size: undefined },
    ]);

    // call is unavailable in withCheck; check survives alone -> rescued.
    const collapsed = normalizePolicyOptions(
      [
        { action: "check", weight: 60 },
        { action: "call", weight: 40 },
      ],
      withCheck,
      sizingCtxOf(),
    );
    expect(collapsed).toEqual([
      { action: "check", weight: 1, amount: undefined, size: undefined },
    ]);
  });

  it("returns null when no legal option survives", () => {
    // call is not available in withCheck.
    expect(
      normalizePolicyOptions(
        [{ action: "call", weight: 100 }],
        withCheck,
        sizingCtxOf(),
      ),
    ).toBeNull();
    expect(normalizePolicyOptions([], withCheck, sizingCtxOf())).toBeNull();
  });

  it("maps action aliases inside options", () => {
    const opts = normalizePolicyOptions(
      [
        { action: "bet", weight: 60, amount: 10 }, // legacy amount snaps to 4x
        { action: "all-in", weight: 40 },
      ],
      withCheck,
      sizingCtxOf(),
    );
    expect(opts).not.toBeNull();
    expect(opts!.map((o) => o.action)).toEqual(["raise", "allin"]);
    expect(opts![0].amount).toBe(8);
    expect(opts![1].amount).toBe(100);
  });

  it("resolves raise size tokens through the fixed ladder", () => {
    const opts = normalizePolicyOptions(
      [
        { action: "raise", weight: 60, size: "2.5x" },
        { action: "raise", weight: 40, size: "4x" },
      ],
      withCheck,
      sizingCtxOf(),
    );
    expect(opts).not.toBeNull();
    expect(opts![0]).toMatchObject({
      action: "raise",
      amount: 5,
      size: "2.5x",
    });
    expect(opts![1]).toMatchObject({ action: "raise", amount: 8, size: "4x" });
  });

  it("drops a raise option whose size token is invalid for the street", () => {
    // "1/2" is a postflop token; preflop drops the option entirely.
    const opts = normalizePolicyOptions(
      [
        { action: "raise", weight: 60, size: "1/2" },
        { action: "call", weight: 25 },
        { action: "fold", weight: 15 },
      ],
      noCheck,
      sizingCtxOf(),
    );
    expect(opts).not.toBeNull();
    expect(opts!.map((o) => o.action)).toEqual(["call", "fold"]);
    expect(opts![0].weight).toBeCloseTo(25 / 40, 6);
    expect(opts![1].weight).toBeCloseTo(15 / 40, 6);
  });

  it("drops a raise option missing both size and amount, rescuing the rest", () => {
    // raise is dropped; fold survives alone and is rescued.
    expect(
      normalizePolicyOptions(
        [
          { action: "raise", weight: 60 },
          { action: "fold", weight: 40 },
        ],
        noCheck,
        sizingCtxOf(),
      ),
    ).toEqual([
      { action: "fold", weight: 1, amount: undefined, size: undefined },
    ]);
  });

  it("snaps a legacy raise amount to the nearest ladder tier", () => {
    const opts = normalizePolicyOptions(
      [
        { action: "raise", weight: 50, amount: 1 }, // nearest is 2.5x (5)
        { action: "raise", weight: 50, amount: 500 }, // nearest is 4x (8)
      ],
      withCheck,
      sizingCtxOf(),
    );
    expect(opts).not.toBeNull();
    expect(opts![0].amount).toBe(5);
    expect(opts![1].amount).toBe(8);
  });

  it("converts stack-collapsed raises to allin and dedups them", () => {
    // 6 chips left: every preflop tier commits >= 75% of the stack.
    const s = state();
    s.players[0].chips = 6;
    const opts = normalizePolicyOptions(
      [
        { action: "raise", weight: 40, size: "2.5x" },
        { action: "raise", weight: 30, size: "4x" },
        { action: "allin", weight: 20 },
        { action: "fold", weight: 10 },
      ],
      [
        { type: "fold" },
        { type: "raise", min: 2, max: 6 },
        { type: "allin", amount: 6 },
      ],
      sizingCtxOf(s),
    );
    expect(opts).not.toBeNull();
    expect(opts!.map((o) => o.action)).toEqual(["allin", "fold"]);
    expect(opts![0]).toMatchObject({ amount: 6, size: "2.5x", weight: 0.9 });
    expect(opts![1].weight).toBeCloseTo(0.1);
  });

  it("keeps hand 9's 85% shove when a 2/3 bet exceeds the stack in either order", () => {
    const s = state();
    s.phase = "turn";
    s.pot = 140000;
    s.bigBlind = 1000;
    s.currentBet = 0;
    s.players[0].chips = 18000;
    const bet = { action: "raise", size: "2/3", weight: 55 };
    const shove = { action: "allin", weight: 30 };
    for (const order of [[bet, shove], [shove, bet]]) {
      const options = normalizePolicyOptions(
        [...order, { action: "check", weight: 15 }],
        getAvailableActions(s, "ai1"),
        sizingCtxOf(s),
      );
      expect(options).toMatchObject([
        { action: "allin", amount: 18000, weight: 0.85 },
        { action: "check", weight: 0.15 },
      ]);
    }
  });

  it("merges undersized tiers at the same minimum without merging a larger bet", () => {
    const s = state();
    s.phase = "flop";
    s.currentBet = 0;
    s.pot = 4;
    const options = normalizePolicyOptions(
      [
        { action: "raise", size: "1/3", weight: 25 },
        { action: "raise", size: "1/2", weight: 30 },
        { action: "raise", size: "pot", weight: 15 },
        { action: "check", weight: 30 },
      ],
      withCheck,
      sizingCtxOf(s),
    );
    expect(options).toMatchObject([
      { action: "raise", amount: 2, weight: 0.55 },
      { action: "raise", amount: 4, weight: 0.15 },
      { action: "check", weight: 0.3 },
    ]);
  });

  it("remaps call to allin when the facing bet exceeds the stack", () => {
    // 12 chips left facing a 40 bet: no plain call exists, allin is the
    // equivalent capped call and must not collapse into a fold-only rescue.
    const s = state();
    s.players[0].chips = 12;
    s.currentBet = 40;
    const actions: ActionOption[] = [
      { type: "fold" },
      { type: "allin", amount: 12 },
    ];
    const opts = normalizePolicyOptions(
      [
        { action: "call", weight: 80 },
        { action: "fold", weight: 20 },
      ],
      actions,
      sizingCtxOf(s),
    );
    expect(opts).not.toBeNull();
    expect(opts!.map((o) => o.action)).toEqual(["allin", "fold"]);
    expect(opts![0]).toMatchObject({ amount: 12 });
    expect(opts![0].weight).toBeCloseTo(0.8, 6);
    expect(opts![1].weight).toBeCloseTo(0.2, 6);
  });

  it("merges a remapped call with an explicit allin option", () => {
    const s = state();
    s.players[0].chips = 12;
    s.currentBet = 40;
    const actions: ActionOption[] = [
      { type: "fold" },
      { type: "allin", amount: 12 },
    ];
    for (const raw of [
      [
        { action: "call", weight: 60 },
        { action: "allin", weight: 40 },
      ],
      [
        { action: "allin", weight: 40 },
        { action: "call", weight: 60 },
      ],
    ]) {
      const opts = normalizePolicyOptions(raw, actions, sizingCtxOf(s));
      // Total allin intent survives either order: weights merge into one
      // option that is then rescued as the sole survivor.
      expect(opts).toEqual([
        { action: "allin", weight: 1, amount: 12, size: undefined },
      ]);
    }
  });

  it("leaves call untouched when a plain call is available", () => {
    const opts = normalizePolicyOptions(
      [
        { action: "call", weight: 70 },
        { action: "fold", weight: 30 },
      ],
      noCheck,
      sizingCtxOf(),
    );
    expect(opts).not.toBeNull();
    expect(opts!.map((o) => o.action)).toEqual(["call", "fold"]);
    expect(opts![0].weight).toBeCloseTo(0.7, 6);
  });

  it("returns null on a non-positive total weight", () => {
    expect(
      normalizePolicyOptions(
        [
          { action: "call", weight: -1 },
          { action: "fold", weight: -2 },
        ],
        noCheck,
        sizingCtxOf(),
      ),
    ).toBeNull();
  });
});

describe("samplePolicyOption", () => {
  const options = [
    { action: "raise" as const, weight: 0.5, amount: 10 },
    { action: "call" as const, weight: 0.3 },
    { action: "fold" as const, weight: 0.2 },
  ];

  it("picks by cumulative weight", () => {
    expect(samplePolicyOption(options, 0.0).action).toBe("raise");
    expect(samplePolicyOption(options, 0.49).action).toBe("raise");
    expect(samplePolicyOption(options, 0.5).action).toBe("call");
    expect(samplePolicyOption(options, 0.79).action).toBe("call");
    expect(samplePolicyOption(options, 0.8).action).toBe("fold");
    expect(samplePolicyOption(options, 0.99999999).action).toBe("fold");
  });

  it("clamps out-of-range rolls", () => {
    expect(samplePolicyOption(options, -5).action).toBe("raise");
    expect(samplePolicyOption(options, 7).action).toBe("fold");
  });
});

describe("decideAiAction legacy single-action compat path", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    setAiPolicySampleRngForTests();
    setAiDecisionRngForTests();
  });

  it("passes through a legal single-action LLM decision", async () => {
    vi.mocked(callLlm).mockResolvedValue({ action: "raise", size: "3x" });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "raise",
      amount: 6,
    });
  });

  it("accepts optional thought/plan in the legacy single-action payload", async () => {
    vi.mocked(callLlm).mockResolvedValue({
      action: "raise",
      size: "3x",
      thought: "强牌价值加注",
      plan: "翻牌继续价值",
    });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "raise",
      amount: 6,
    });
  });

  it("rewrites a free-check fold into check in the legacy path", async () => {
    vi.mocked(callLlm).mockResolvedValue({ action: "fold" });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "check",
    });
  });

  it("snaps a legacy amount-only raise to the nearest ladder tier", async () => {
    vi.mocked(callLlm).mockResolvedValue({ action: "raise", amount: 10 });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "raise",
      amount: 8, // nearest tier is 4x
    });
  });

  it("falls back when the LLM returns null (timeout/network)", async () => {
    vi.mocked(callLlm).mockResolvedValue(null);
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "check",
    });
    await expect(decideAiAction(state(), "ai1", noCheck)).resolves.toEqual({
      action: "fold",
    });
  });

  it("falls back on schema-invalid output", async () => {
    vi.mocked(callLlm).mockResolvedValue({ action: "bluff", amount: -3 });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "check",
    });
  });

  it("falls back when the action is not in availableActions", async () => {
    // check unavailable but the model wants to check
    vi.mocked(callLlm).mockResolvedValue({ action: "check", amount: 0 });
    await expect(decideAiAction(state(), "ai1", noCheck)).resolves.toEqual({
      action: "fold",
    });
  });

  it("snaps out-of-bounds legacy raise amounts onto the ladder", async () => {
    vi.mocked(callLlm).mockResolvedValue({ action: "raise", amount: 1 });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "raise",
      amount: 5, // nearest tier is 2.5x
    });
    vi.mocked(callLlm).mockResolvedValue({ action: "raise", amount: 500 });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "raise",
      amount: 8, // nearest tier is 4x
    });
  });

  it("snaps an omitted raise amount to the smallest tier", async () => {
    vi.mocked(callLlm).mockResolvedValue({ action: "raise" });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "raise",
      amount: 5,
    });
  });

  it("collapses a short-stack raise into an allin action", async () => {
    const s = state();
    s.players[0].chips = 6;
    vi.mocked(callLlm).mockResolvedValue({ action: "raise", size: "4x" });
    await expect(
      decideAiAction(s, "ai1", [
        { type: "fold" },
        { type: "raise", min: 2, max: 6 },
        { type: "allin", amount: 6 },
      ]),
    ).resolves.toEqual({ action: "allin", amount: 6 });
  });

  it("rounds a fractional raise amount", async () => {
    vi.mocked(callLlm).mockResolvedValue({ action: "raise", amount: 7.6 });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "raise",
      amount: 8,
    });
  });

  it("maps the bet alias to raise", async () => {
    vi.mocked(callLlm).mockResolvedValue({ action: "bet", amount: 10 });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "raise",
      amount: 8, // snapped to the nearest tier
    });
  });

  it("maps allin spelling variants", async () => {
    vi.mocked(callLlm).mockResolvedValue({ action: "all-in" });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "allin",
      amount: 100,
    });
  });

  it("falls back when raise is requested but unavailable", async () => {
    vi.mocked(callLlm).mockResolvedValue({ action: "raise", amount: 10 });
    const noRaise: ActionOption[] = [
      { type: "fold" },
      { type: "call", amount: 4 },
    ];
    await expect(decideAiAction(state(), "ai1", noRaise)).resolves.toEqual({
      action: "fold",
    });
  });

  it("fills the allin amount from the option list when omitted", async () => {
    vi.mocked(callLlm).mockResolvedValue({ action: "allin" });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "allin",
      amount: 100,
    });
  });

  it("ignores a bogus allin amount and uses the full stack", async () => {
    vi.mocked(callLlm).mockResolvedValue({ action: "allin", amount: 0 });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "allin",
      amount: 100,
    });
  });

  it("falls back when the LLM call throws", async () => {
    vi.mocked(callLlm).mockRejectedValue(new Error("boom"));
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "check",
    });
  });

  const readyProfile = {
    userId: "u2",
    username: "h2",
    isAi: false,
    hands: 6,
    ready: true,
    stats: {
      hands: 6,
      vpip: 30,
      pfr: 20,
      threeBet: null,
      af: 1.5,
      foldToRaise: 50,
      foldToCbet: null,
      wtsd: 25,
    },
    note: "翻前很紧",
  };

  it("forwards ready opponent profiles into the LLM prompt", async () => {
    vi.mocked(callLlm).mockResolvedValue({ action: "check", amount: 0 });
    await decideAiAction(state(), "ai1", withCheck, [readyProfile]);
    const userContent = vi.mocked(callLlm).mock.calls[0][1];
    expect(userContent).toContain("opponentProfiles");
    expect(userContent).toContain("翻前很紧");
  });

  it("does not inject profiles below the sample threshold", async () => {
    vi.mocked(callLlm).mockResolvedValue({ action: "check", amount: 0 });
    await decideAiAction(state(), "ai1", withCheck, [
      { ...readyProfile, ready: false, stats: null, note: null },
    ]);
    const userContent = vi.mocked(callLlm).mock.calls[0][1];
    expect(userContent).not.toContain("opponentProfiles");
  });
});

describe("decideAiAction policy path", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    setAiPolicySampleRngForTests();
    setAiDecisionRngForTests();
  });

  it("samples the picked option from a valid distribution", async () => {
    setAiPolicySampleRngForTests(() => 0.4);
    vi.mocked(callLlm).mockResolvedValue({
      options: [
        { action: "raise", size: "3x", weight: 50 },
        { action: "check", weight: 30 },
        { action: "fold", weight: 20 },
      ],
    });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "raise",
      amount: 6,
    });
  });

  it("sampling lands on later options by cumulative weight", async () => {
    setAiPolicySampleRngForTests(() => 0.95);
    vi.mocked(callLlm).mockResolvedValue({
      options: [
        { action: "raise", size: "3x", weight: 50 },
        { action: "check", weight: 30 },
      ],
    });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "check",
    });
  });

  it("filters fold from a free-check policy before sampling", async () => {
    setAiPolicySampleRngForTests(() => 0.9);
    vi.mocked(callLlm).mockResolvedValue({
      thought: "免费过牌",
      plan: "过牌看转牌",
      options: [
        { action: "fold", weight: 50 },
        { action: "check", weight: 50 },
      ],
    });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "check",
    });
  });

  it("records thought/plan per hand and injects myPreviousPlans next street", async () => {
    clearAllHandPlansForTests();
    setAiPolicySampleRngForTests(() => 0);
    vi.mocked(callLlm).mockResolvedValue({
      thought: "AK 强牌开池",
      plan: "开池后持续施压",
      options: [{ action: "raise", size: "2.5x", weight: 100 }],
    });
    await decideAiAction(
      state(),
      "ai1",
      withCheck,
      undefined,
      null,
      undefined,
      { handKey: "hand-1" },
    );
    expect(getHandPlans("hand-1", "ai1")).toEqual([
      {
        street: "preflop",
        thought: "AK 强牌开池",
        plan: "开池后持续施压",
        action: "raise",
      },
    ]);

    // Next street in the same hand sees the memory in its context.
    vi.mocked(callLlm).mockClear();
    vi.mocked(callLlm).mockResolvedValue({
      thought: "翻牌继续价值",
      plan: "转牌继续打",
      options: [{ action: "check", weight: 100 }],
    });
    const flop = state();
    flop.phase = "flop";
    flop.communityCards = [
      { rank: "K", suit: "spades" },
      { rank: "7", suit: "diamonds" },
      { rank: "2", suit: "clubs" },
    ];
    flop.currentBet = 0;
    flop.actionLog = ["--- flop ---"];
    await decideAiAction(flop, "ai1", withCheck, undefined, null, undefined, {
      handKey: "hand-1",
    });
    const userContent = vi.mocked(callLlm).mock.calls[0][1];
    expect(userContent).toContain("myPreviousPlans");
    expect(userContent).toContain("AK 强牌开池");
    expect(userContent).toContain("开池后持续施压");
    expect(getHandPlans("hand-1", "ai1")).toHaveLength(2);
    clearAllHandPlansForTests();
  });

  it("resolves 3-bet sizings as multipliers of the open", async () => {
    // Facing a 3BB open (currentBet 6, last raise increment 4).
    const s = state();
    s.currentBet = 6;
    s.minRaise = 4;
    setAiPolicySampleRngForTests(() => 0);
    vi.mocked(callLlm).mockResolvedValue({
      options: [
        { action: "raise", size: "2.5x", weight: 60 },
        { action: "fold", weight: 40 },
      ],
    });
    await expect(
      decideAiAction(s, "ai1", [
        { type: "fold" },
        { type: "call", amount: 6 },
        { type: "raise", min: 8, max: 100 },
        { type: "allin", amount: 100 },
      ]),
    ).resolves.toEqual({ action: "raise", amount: 15 });
  });

  it("rescues the surviving option when every raise option lacks a size", async () => {
    vi.mocked(callLlm).mockResolvedValue({
      options: [
        { action: "raise", weight: 60 }, // no size, no amount -> dropped
        { action: "fold", weight: 40 }, // survives alone -> rescued
      ],
    });
    await expect(decideAiAction(state(), "ai1", noCheck)).resolves.toEqual({
      action: "fold",
    });
  });

  it("drops illegal options and samples among the survivors", async () => {
    setAiPolicySampleRngForTests(() => 0.99);
    vi.mocked(callLlm).mockResolvedValue({
      options: [
        { action: "check", weight: 50 }, // illegal under noCheck
        { action: "call", weight: 30 },
        { action: "fold", weight: 20 },
      ],
    });
    await expect(decideAiAction(state(), "ai1", noCheck)).resolves.toEqual({
      action: "fold",
    });
  });

  it("rescues a degenerate policy whose only legal option survives", async () => {
    vi.mocked(callLlm).mockResolvedValue({
      options: [{ action: "call", weight: 100, amount: 4 }],
    });
    await expect(decideAiAction(state(), "ai1", noCheck)).resolves.toEqual({
      action: "call",
      amount: 4,
    });
  });

  // Recreate the observed prices and hints, not the unknown private cards.
  it.each([
    [7, "preflop", 4500, 3000, 46500, 50.8],
    [7, "preflop", 35500, 19500, 43500, 32.6],
    [7, "flop", 92500, 24000, 24000, 14.2],
    [9, "flop", 80000, 20000, 35000, 11.4],
    [9, "river", 270500, 61500, 100000, 2.8],
    [24, "river", 159000, 79000, 32250, 0.6],
  ] as const)(
    "retains pure fold in hand %i on %s (pot %i, facing %i)",
    async (handNumber, phase, pot, currentBet, chips, equityPct) => {
      const s = state();
      Object.assign(s, {
        handNumber,
        phase,
        pot,
        currentBet,
        bigBlind: 1000,
        smallBlind: 500,
      });
      s.players[0].chips = chips;
      s.players[1].bet = currentBet;
      s.players[1].chips = 100000;
      const hint = vi.spyOn(equityRanges, "buildEquityHint").mockReturnValue({
        equityPct,
        opponents: 1,
        basis: "vpip-range",
      });
      try {
        vi.mocked(callLlm).mockResolvedValue({
          options: [{ action: "fold", weight: 100 }],
        });
        // At roll zero the former cap always injected a call or a shove.
        const sample = vi.fn(() => 0);
        setAiPolicySampleRngForTests(sample);
        const actions = getAvailableActions(s, "ai1");
        await expect(decideAiAction(s, "ai1", actions)).resolves.toEqual({
          action: "fold",
        });
        expect(sample).toHaveBeenCalledOnce(); // not a fallback fold
        const ctx = JSON.parse(vi.mocked(callLlm).mock.calls[0][1]);
        expect(ctx.equityHint.equityPct).toBe(equityPct);
        if (phase !== "preflop") expect(ctx.committed).toBe(true);
      } finally {
        hint.mockRestore();
      }
    },
  );

  it.each([
    [0, "fold"],
    [0.69, "fold"],
    [0.71, "call"],
    [0.89, "call"],
    [0.91, "raise"],
  ] as const)(
    "preserves hand 7's 70/20/10 mix at roll %f",
    async (roll, action) => {
      const s = state();
      Object.assign(s, {
        pot: 7500,
        currentBet: 3000,
        minRaise: 2000,
        bigBlind: 1000,
        smallBlind: 500,
      });
      s.handNumber = 7;
      s.players[0].bet = 500;
      s.players[0].chips = 42500;
      s.players[1].chips = 47000;
      s.players[1].bet = 3000;
      const hint = vi.spyOn(equityRanges, "buildEquityHint").mockReturnValue({
        equityPct: 48.8,
        opponents: 1,
        basis: "vpip-range",
      });
      try {
        vi.mocked(callLlm).mockResolvedValue({
          options: [
            { action: "fold", weight: 70 },
            { action: "call", weight: 20 },
            { action: "raise", size: "3x", weight: 10 },
          ],
        });
        setAiPolicySampleRngForTests(() => roll);
        const picked = await decideAiAction(
          s,
          "ai1",
          getAvailableActions(s, "ai1"),
        );
        expect(picked.action).toBe(action);
        if (action === "raise") expect(picked.amount).toBe(8500);
      } finally {
        hint.mockRestore();
      }
    },
  );

  it("still honors an intentional capped all-in call", async () => {
    const s = state();
    s.players[0].chips = 12;
    s.pot = 60;
    s.currentBet = 40;
    vi.mocked(callLlm).mockResolvedValue({
      options: [{ action: "call", weight: 100 }],
    });
    await expect(
      decideAiAction(s, "ai1", getAvailableActions(s, "ai1")),
    ).resolves.toEqual({
      action: "allin",
      amount: 12,
    });
  });

  it("falls back when no legal option survives", async () => {
    vi.mocked(callLlm).mockResolvedValue({
      options: [{ action: "check", weight: 100 }], // check illegal under noCheck
    });
    await expect(decideAiAction(state(), "ai1", noCheck)).resolves.toEqual({
      action: "fold",
    });
  });

  it("falls back on a malformed distribution (bad weights)", async () => {
    vi.mocked(callLlm).mockResolvedValue({
      options: [
        { action: "check", weight: -5 },
        { action: "fold", weight: "lots" },
      ],
    });
    await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
      action: "check",
    });
  });

  it("falls back on adversarial payloads without throwing", async () => {
    const payloads: unknown[] = [
      { options: "not-an-array" },
      { options: null },
      { options: [] },
      { options: [{}, {}, {}] },
      { options: [{ action: "check" }] }, // no weight
      {
        options: [
          { action: "check", weight: 0 },
          { action: "fold", weight: 0 },
        ],
      },
      {
        options: Array.from({ length: 6 }, () => ({
          action: "fold",
          weight: 1,
        })),
      }, // > 5 options
    ];
    for (const payload of payloads) {
      vi.mocked(callLlm).mockResolvedValue(payload as Record<string, unknown>);
      await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
        action: "check",
      });
    }
  });

  it("uses the fallback decision temperature and 480 max tokens", async () => {
    setAiDecisionRngForTests(() => 0.999);
    vi.mocked(callLlm).mockResolvedValue({
      options: [
        { action: "check", weight: 60 },
        { action: "fold", weight: 40 },
      ],
    });
    await decideAiAction(state(), "ai1", withCheck);
    const [, , opts] = vi.mocked(callLlm).mock.calls[0];
    expect(opts).toMatchObject({ temperature: 0.8, maxTokens: 480 });
  });

  it("reverts to the legacy contract when aiPolicyEnabled is false", async () => {
    const prev = config.aiPolicyEnabled;
    config.aiPolicyEnabled = false;
    try {
      vi.mocked(callLlm).mockResolvedValue({ action: "check", amount: 0 });
      await decideAiAction(state(), "ai1", withCheck);
      const [systemPrompt, userContent] = vi.mocked(callLlm).mock.calls[0];
      expect(systemPrompt).toContain(
        '{"action":"fold|check|call|raise|allin","size":"1/2"}',
      );
      expect(systemPrompt).not.toContain('"options"');
      expect(userContent).not.toContain("equityHint");
    } finally {
      config.aiPolicyEnabled = prev;
    }
  });

  it("ignores a policy payload entirely when aiPolicyEnabled is false", async () => {
    const prev = config.aiPolicyEnabled;
    config.aiPolicyEnabled = false;
    try {
      vi.mocked(callLlm).mockResolvedValue({
        options: [
          { action: "fold", weight: 60 },
          { action: "check", weight: 40 },
        ],
      });
      // Policy schema skipped, single-action parse fails -> fallback.
      await expect(decideAiAction(state(), "ai1", withCheck)).resolves.toEqual({
        action: "check",
      });
    } finally {
      config.aiPolicyEnabled = prev;
    }
  });
});

describe("decideAiAction persona injection", () => {
  const maniac = {
    id: "p1",
    slug: "maniac",
    displayName: "疯狂型",
    styleLabel: "MANIAC",
    promptSection: "你是一名疯狂型玩家PERSONA_MARKER。",
    temperature: 1.0,
    bluffHintRate: 0.4,
    seedTemperature: 1.0,
    seedBluffHintRate: 0.4,
    evolvedAt: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    resetPersonasForTests();
    bindUserPersona("ai1", maniac);
  });

  afterEach(() => {
    setAiDecisionRngForTests();
    setAiPolicySampleRngForTests();
    resetPersonasForTests();
  });

  it("uses only live profiles and measures fold equity against players able to fold", async () => {
    const s = state();
    s.players.push(
      { ...s.players[1], userId: "inactive", username: "gone", folded: true },
      {
        ...s.players[1],
        userId: "short",
        username: "short",
        allIn: true,
        chips: 0,
      },
    );
    const profiles = s.players.map((p) => ({
      userId: p.userId,
      username: p.username,
      isAi: !!p.isAi,
      hands: 25,
      ready: true,
      note: null,
      stats: {
        hands: 25,
        vpip: 30,
        pfr: 20,
        af: 2,
        threeBet: null,
        foldToCbet: 10,
        foldToRaise: 70,
        wtsd: p.userId === "u2" ? 20 : 95,
      },
      opportunities: { foldToCbet: 6, foldToRaise: 10, wtsd: 8, threeBet: 5 },
    }));
    const onDecision = vi.fn();
    setAiDecisionRngForTests(() => 0);
    vi.mocked(callLlm).mockResolvedValue({ action: "call" });
    await decideAiAction(s, "ai1", noCheck, profiles, null, [], { onDecision });
    const ctx = JSON.parse(vi.mocked(callLlm).mock.calls[0][1]);
    expect(ctx.opponentProfiles).toMatchObject([
      { name: "h2", canFold: true },
      { name: "short", canFold: false },
    ]);
    expect(ctx.bluffBias).toBeUndefined();
    expect(onDecision.mock.calls[0][0]).toMatchObject({
      foldable: 1,
      opponentFactor: 1.3,
    });
    s.players[1].allIn = true;
    await decideAiAction(s, "ai1", noCheck, profiles, null, [], { onDecision });
    expect(onDecision.mock.calls[1][0]).toMatchObject({
      foldable: 0,
      bluffRoll: "none",
      bluffBias: false,
    });
  });

  it("ignores small opportunity counts and never treats one showdown as a station", async () => {
    const onDecision = vi.fn();
    vi.mocked(callLlm).mockResolvedValue({ action: "call" });
    await decideAiAction(
      state(),
      "ai1",
      noCheck,
      [
        {
          userId: "u2",
          username: "h2",
          isAi: false,
          hands: 20,
          ready: true,
          note: null,
          stats: {
            hands: 20,
            vpip: 30,
            pfr: 20,
            af: 2,
            threeBet: null,
            foldToCbet: 90,
            foldToRaise: 95,
            wtsd: 100,
          },
          opportunities: {
            foldToCbet: 1,
            foldToRaise: 1,
            wtsd: 1,
            threeBet: 0,
          },
        },
      ],
      null,
      [],
      { onDecision },
    );
    expect(onDecision.mock.calls[0][0].opponentFactor).toBe(1);
  });

  it("marks reused rolls and separates private memory from the persisted trace", async () => {
    const rng = vi.fn().mockReturnValue(0);
    setAiDecisionRngForTests(rng);
    const onDecision = vi.fn();
    const opts = { handKey: "roll-trace", onDecision };
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      vi.mocked(callLlm).mockResolvedValue({
        thought: "SECRET",
        plan: "SECRET",
        options: [
          { action: "raise", size: "2.5x", weight: 80 },
          { action: "check", size: "SECRET", weight: 20 },
        ],
      });
      setAiPolicySampleRngForTests(() => 0.95);
      await decideAiAction(state(), "ai1", withCheck, [], null, [], opts);
      expect(getHandPlans(opts.handKey, "ai1")).toEqual([]);
      const [trace, plan] = onDecision.mock.calls[0];
      expect(trace).toMatchObject({
        bluffRoll: "new",
        selected: "check",
        policy: [{ weight: 0.8 }, { weight: 0.2 }],
      });
      expect(trace.bluffRate).toBeGreaterThan(0);
      expect(plan.invalidated).toContain("其他分支");
      expect(JSON.stringify(trace)).not.toContain("SECRET");
      expect(JSON.stringify(log.mock.calls)).not.toContain("SECRET");
      await decideAiAction(state(), "ai1", withCheck, [], null, [], opts);
      expect(rng).toHaveBeenCalledTimes(1);
      expect(onDecision.mock.calls[1][0].bluffRoll).toBe("reused");
      expect(onDecision.mock.calls[1][0].bluffRate).toBeUndefined();
    } finally {
      log.mockRestore();
      clearAllHandPlansForTests();
    }
  });

  it("drops a continuation plan when raised and when the board changes", async () => {
    clearAllHandPlansForTests();
    const opts = { handKey: "new-pressure" };
    const s = state();
    s.phase = "flop";
    s.currentBet = 0;
    s.players[0].cards = [
      { rank: "K", suit: "hearts" },
      { rank: "K", suit: "diamonds" },
    ];
    s.communityCards = [
      { rank: "Q", suit: "hearts" },
      { rank: "7", suit: "hearts" },
      { rank: "2", suit: "clubs" },
    ];
    setAiDecisionRngForTests(() => 0);
    vi.mocked(callLlm).mockResolvedValue({
      action: "raise",
      size: "pot",
      plan: "继续施压",
    });
    await decideAiAction(s, "ai1", withCheck, [], null, [], opts);
    s.publicActions = [
      {
        street: "flop",
        userId: "ai1",
        action: "bet",
        amount: 3,
        streetTotal: 3,
      },
      {
        street: "flop",
        userId: "u2",
        action: "raise",
        amount: 7,
        streetTotal: 7,
      },
    ];
    s.currentBet = 7;
    s.players[0].bet = 3;
    vi.mocked(callLlm).mockResolvedValue({
      action: "call",
      plan: "坚持旧计划",
    });
    await decideAiAction(s, "ai1", noCheck, [], null, [], opts);
    const second = JSON.parse(vi.mocked(callLlm).mock.calls[1][1]);
    expect(second.myPreviousPlans).toMatchObject([
      { action: "raise", reassess: ["对手再加注"] },
    ]);
    expect(second.bluffBias).toBeUndefined();
    expect(JSON.stringify(second)).not.toContain("继续施压");
    s.publicActions.push({
      street: "flop",
      userId: "ai1",
      action: "call",
      amount: 4,
      streetTotal: 7,
    });
    s.communityCards.push({ rank: "A", suit: "hearts" });
    s.phase = "turn";
    s.players[0].bet = 0;
    s.currentBet = 0;
    await decideAiAction(s, "ai1", withCheck, [], null, [], opts);
    const third = JSON.parse(vi.mocked(callLlm).mock.calls[2][1]);
    expect(third.myPreviousPlans[0].reassess).toContain("公共牌威胁改变");
    expect(JSON.stringify(third)).not.toContain("坚持旧计划");
    clearAllHandPlansForTests();
  });

  it("uses the persona system prompt and persona temperature", async () => {
    setAiDecisionRngForTests(() => 0.999); // no bluff bias
    vi.mocked(callLlm).mockResolvedValue({ action: "check", amount: 0 });
    await decideAiAction(state(), "ai1", withCheck);
    const [systemPrompt, , opts] = vi.mocked(callLlm).mock.calls[0];
    expect(systemPrompt).toContain("PERSONA_MARKER");
    expect(systemPrompt).toContain("你的人格设定");
    expect(opts).toMatchObject({ temperature: 1.0 });
  });

  it("injects the soft bluff bias when the roll lands under bluffHintRate", async () => {
    setAiDecisionRngForTests(() => 0.1);
    vi.mocked(callLlm).mockResolvedValue({ action: "check", amount: 0 });
    await decideAiAction(state(), "ai1", withCheck);
    const userContent = vi.mocked(callLlm).mock.calls[0][1];
    expect(userContent).toContain("bluffBias");
    expect(userContent).toContain("候选之一");
    // Soft bias must not demand following through.
    expect(userContent).not.toContain("贯彻到底");
  });

  it("skips the bluff bias when the roll lands above bluffHintRate", async () => {
    setAiDecisionRngForTests(() => 0.9);
    vi.mocked(callLlm).mockResolvedValue({ action: "check", amount: 0 });
    await decideAiAction(state(), "ai1", withCheck);
    const userContent = vi.mocked(callLlm).mock.calls[0][1];
    expect(userContent).not.toContain("bluffBias");
  });

  it("falls back to the base prompt for unbound users", async () => {
    setAiDecisionRngForTests(() => 0); // would fire if a persona existed
    vi.mocked(callLlm).mockResolvedValue({ action: "check", amount: 0 });
    await decideAiAction(state(), "u2", withCheck);
    const [systemPrompt, userContent, opts] = vi.mocked(callLlm).mock.calls[0];
    expect(systemPrompt).not.toContain("## 你的人格设定");
    expect(systemPrompt).not.toContain("PERSONA_MARKER");
    expect(userContent).not.toContain("bluffBias");
    // Unbound users fall back to config.aiDecisionTemperature (0.8).
    expect(opts).toMatchObject({ temperature: 0.8 });
  });
});
