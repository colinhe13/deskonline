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
  applyFoldCaps,
  decideAiAction,
  fallbackAction,
  FOLD_CAP_COMMITTED,
  FOLD_CAP_EQUITY_ADVANTAGE,
  hasEquityAdvantage,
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
import type { BettingMath } from "../ai/prompt.js";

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
    expect(opts![0]).toMatchObject({ amount: 6, size: "2.5x" });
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

describe("applyFoldCaps", () => {
  const foldOnly = [
    {
      action: "fold" as const,
      weight: 1,
      amount: undefined,
      size: undefined,
    },
  ];
  const allinActions: ActionOption[] = [
    { type: "fold" },
    { type: "allin", amount: 12 },
  ];

  it("is a no-op without caps", () => {
    expect(applyFoldCaps(foldOnly, allinActions, {})).toBe(foldOnly);
  });

  it("injects a defensive action into a fold-only policy when committed", () => {
    expect(applyFoldCaps(foldOnly, allinActions, { committed: true })).toEqual([
      {
        action: "allin",
        weight: 1 - FOLD_CAP_COMMITTED,
        amount: 12,
        size: undefined,
      },
      {
        action: "fold",
        weight: FOLD_CAP_COMMITTED,
        amount: undefined,
        size: undefined,
      },
    ]);
  });

  it("prefers a plain call over allin as the injected action", () => {
    const callActions: ActionOption[] = [
      { type: "fold" },
      { type: "call", amount: 4 },
    ];
    const out = applyFoldCaps(foldOnly, callActions, { committed: true });
    expect(out[0]).toEqual({
      action: "call",
      weight: 1 - FOLD_CAP_COMMITTED,
      amount: 4,
      size: undefined,
    });
  });

  it("caps a dominant fold and redistributes proportionally", () => {
    const out = applyFoldCaps(
      [
        { action: "fold", weight: 0.8, amount: undefined, size: undefined },
        { action: "call", weight: 0.12, amount: 4 },
        { action: "raise", weight: 0.08, amount: 8, size: "4x" },
      ],
      noCheck,
      { committed: true },
    );
    const byAction = Object.fromEntries(out.map((o) => [o.action, o.weight]));
    expect(byAction.fold).toBeCloseTo(FOLD_CAP_COMMITTED, 6);
    // 0.65 excess split 3:2 over call/raise.
    expect(byAction.call).toBeCloseTo(0.12 + 0.39, 6);
    expect(byAction.raise).toBeCloseTo(0.08 + 0.26, 6);
    expect(out.reduce((s, o) => s + o.weight, 0)).toBeCloseTo(1, 6);
  });

  it("applies the stricter equity-advantage cap", () => {
    const out = applyFoldCaps(foldOnly, allinActions, {
      committed: true,
      equityAdvantage: true,
    });
    expect(out[0].weight).toBeCloseTo(1 - FOLD_CAP_EQUITY_ADVANTAGE, 6);
    expect(out[1].weight).toBeCloseTo(FOLD_CAP_EQUITY_ADVANTAGE, 6);
  });

  it("leaves fold untouched at or below the cap", () => {
    const policy = [
      { action: "call", weight: 0.9, amount: 4 },
      { action: "fold", weight: 0.1, amount: undefined, size: undefined },
    ];
    expect(applyFoldCaps(policy, noCheck, { committed: true })).toEqual(policy);
  });

  it("is a no-op when the policy has no fold option", () => {
    const policy = [
      { action: "call", weight: 0.6, amount: 4 },
      { action: "raise", weight: 0.4, amount: 8, size: "4x" },
    ];
    expect(applyFoldCaps(policy, noCheck, { committed: true })).toEqual(policy);
  });
});

describe("hasEquityAdvantage", () => {
  const math: BettingMath = {
    toCallRaw: 10,
    toCall: 10,
    effectivePot: 30,
    requiredEquity: 0.25,
    committed: true,
    spr: 3,
    stackBB: 50,
    effectiveStackBB: 50,
  };
  const hint = { equityPct: 25, basis: "uniform" as const, opponents: 1 };

  it("requires a clear +8% safety margin over break-even", () => {
    expect(hasEquityAdvantage({ ...hint, equityPct: 33 }, math)).toBe(true);
    expect(hasEquityAdvantage({ ...hint, equityPct: 32.9 }, math)).toBe(false);
    // Legacy break-even (25% vs 25%) is no longer enough.
    expect(hasEquityAdvantage(hint, math)).toBe(false);
  });

  it("is false below the threshold or without a hint", () => {
    expect(hasEquityAdvantage(undefined, math)).toBe(false);
  });

  it("is false when there is nothing to call", () => {
    expect(hasEquityAdvantage(hint, { ...math, requiredEquity: null })).toBe(
      false,
    );
  });

  it("never overrides the river fold weight when facing a real bet", () => {
    const strong = { ...hint, equityPct: 80 };
    expect(hasEquityAdvantage(strong, math, "river")).toBe(false);
    // River tiny pot odds (<= 15% required) still qualify.
    const cheap = { ...math, requiredEquity: 0.1 };
    expect(hasEquityAdvantage({ ...hint, equityPct: 20 }, cheap, "river")).toBe(
      true,
    );
    expect(
      hasEquityAdvantage({ ...hint, equityPct: 17 }, cheap, "river"),
    ).toBe(false);
  });

  it("does not cap the river fold weight when computed from the anchor", () => {
    const strong = { ...hint, equityPct: 80 };
    const riverCaps = {
      committed: false,
      equityAdvantage: hasEquityAdvantage(strong, math, "river"),
    };
    const policy = [
      {
        action: "fold" as const,
        weight: 0.6,
        amount: undefined,
        size: undefined,
      },
      { action: "call" as const, weight: 0.4, amount: 10 },
    ];
    expect(applyFoldCaps(policy, noCheck, riverCaps)).toEqual(policy);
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
    await decideAiAction(
      flop,
      "ai1",
      withCheck,
      undefined,
      null,
      undefined,
      { handKey: "hand-1" },
    );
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

  it("clamps a fold-only policy when pot-committed before sampling", async () => {
    // 12 chips facing a 40 bet into a 60 pot: committed, so the fold-only
    // output becomes allin 85% / fold 15% before the sampling roll.
    const s = state();
    s.players[0].chips = 12;
    s.pot = 60;
    s.currentBet = 40;
    const actions: ActionOption[] = [
      { type: "fold" },
      { type: "allin", amount: 12 },
    ];
    vi.mocked(callLlm).mockResolvedValue({
      options: [{ action: "fold", weight: 100 }],
    });
    setAiPolicySampleRngForTests(() => 0);
    await expect(decideAiAction(s, "ai1", actions)).resolves.toEqual({
      action: "allin",
      amount: 12,
    });
    // The fold minority survives at the tail of the distribution.
    setAiPolicySampleRngForTests(() => 0.95);
    await expect(decideAiAction(s, "ai1", actions)).resolves.toEqual({
      action: "fold",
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
