import { describe, it, expect } from "vitest";
import {
  buildDecisionContext,
  buildSystemPrompt,
  deriveBettingMath,
  GTO_SYSTEM_PROMPT,
  positionOf,
} from "../ai/prompt.js";
import { config } from "../config.js";
import type { AiPersonaView } from "../ai/personas.js";
import type { GameState, PlayerState } from "../poker/types.js";

function player(overrides: Partial<PlayerState>): PlayerState {
  return {
    userId: "u1",
    username: "AI_XiaoZhi",
    seatIndex: 0,
    chips: 148,
    bet: 0,
    totalBet: 2,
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

function state(overrides: Partial<GameState> = {}): GameState {
  return {
    phase: "flop",
    communityCards: [
      { rank: "Q", suit: "spades" },
      { rank: "7", suit: "diamonds" },
      { rank: "2", suit: "clubs" },
    ],
    pot: 9,
    sidePots: [],
    players: [
      player({
        userId: "ai1",
        username: "AI_XiaoZhi",
        seatIndex: 2,
        cards: [
          { rank: "A", suit: "hearts" },
          { rank: "K", suit: "diamonds" },
        ],
      }),
      player({
        userId: "u2",
        username: "human2",
        seatIndex: 0,
        chips: 120,
        bet: 4,
        cards: [
          { rank: "9", suit: "hearts" },
          { rank: "9", suit: "clubs" },
        ],
      }),
      player({
        userId: "u3",
        username: "human3",
        seatIndex: 1,
        folded: true,
        cards: [
          { rank: "3", suit: "hearts" },
          { rank: "4", suit: "hearts" },
        ],
      }),
    ],
    currentPlayerIndex: 0,
    dealerIndex: 0,
    smallBlind: 1,
    bigBlind: 2,
    currentBet: 4,
    minRaise: 4,
    handNumber: 3,
    actionLog: ["SB (h) posts 1", "BB (h) posts 2", "--- flop ---"],
    ...overrides,
  };
}

describe("buildDecisionContext", () => {
  it("never exposes opponents' hole cards (信息隔离红线)", () => {
    const ctx = buildDecisionContext(state(), "ai1") as {
      opponents: Record<string, unknown>[];
      mySeat: { holeCards: string[] };
    };
    // 自己能看到手牌
    expect(ctx.mySeat.holeCards).toEqual(["Ah", "Kd"]);
    // 对手视角：连 cards 字段都不能存在
    expect(ctx.opponents).toHaveLength(2);
    for (const opp of ctx.opponents) {
      expect(opp).not.toHaveProperty("cards");
      expect(opp).not.toHaveProperty("holeCards");
      expect(JSON.stringify(opp)).not.toContain("9h");
    }
  });

  it("formats community cards and phase", () => {
    const ctx = buildDecisionContext(state(), "ai1") as {
      communityCards: string[];
      phase: string;
      handNo: number;
      pot: number;
      toCall: number;
    };
    expect(ctx.communityCards).toEqual(["Qs", "7d", "2c"]);
    expect(ctx.phase).toBe("flop");
    expect(ctx.handNo).toBe(3);
    expect(ctx.pot).toBe(9);
    expect(ctx.toCall).toBe(4); // currentBet 4 - my bet 0
  });

  it("marks opponent status as folded / allin / active", () => {
    const s = state();
    s.players[2].allIn = true;
    s.players[2].folded = false;
    const ctx = buildDecisionContext(s, "ai1") as {
      opponents: { status: string; seat: number }[];
    };
    const bySeat = Object.fromEntries(
      ctx.opponents.map((o) => [o.seat, o.status]),
    );
    expect(bySeat[1]).toBe("allin");
    expect(bySeat[0]).toBe("active");
  });

  it("computes positions relative to the button (9-max labels)", () => {
    const s = state();
    // players at array idx 0/1/2, dealerIndex = 0 → idx0=BTN, idx1=SB, idx2=BB.
    // Seat numbers are deliberately decoupled from array order.
    const ctx = buildDecisionContext(s, "ai1") as {
      mySeat: { position: string };
      opponents: { position: string; seat: number }[];
    };
    expect(ctx.mySeat.position).toBe("BTN");
    const bySeat = Object.fromEntries(
      ctx.opponents.map((o) => [o.seat, o.position]),
    );
    expect(bySeat[0]).toBe("SB");
    expect(bySeat[1]).toBe("BB");
  });

  it("labels heads-up as BTN and BB", () => {
    const s = state({
      players: [
        player({ userId: "ai1", seatIndex: 0, isDealer: true }),
        player({ userId: "u2", seatIndex: 1 }),
      ],
      dealerIndex: 0,
    });
    const ctx = buildDecisionContext(s, "ai1") as {
      mySeat: { position: string };
      opponents: { position: string }[];
    };
    expect(ctx.mySeat.position).toBe("BTN");
    expect(ctx.opponents[0].position).toBe("BB");
  });

  it("mirrors the action log as history", () => {
    const ctx = buildDecisionContext(state(), "ai1") as { history: string[] };
    expect(ctx.history).toEqual([
      "SB (h) posts 1",
      "BB (h) posts 2",
      "--- flop ---",
    ]);
  });

  it("computes minRaiseAmount consistent with the raise minimum", () => {
    const ctx = buildDecisionContext(state(), "ai1") as {
      minRaiseAmount: number;
    };
    // currentBet 4 + minRaise 4 - my bet 0 = 8
    expect(ctx.minRaiseAmount).toBe(8);
  });
});

describe("buildDecisionContext derived depth/odds fields", () => {
  type Derived = {
    stackBB: number;
    effectiveStackBB: number;
    spr?: number;
    requiredEquityPct?: number;
    committed?: boolean;
  };

  it("exposes stack depth and SPR on the default fixture", () => {
    // me 148 chips, largest active opponent 120, pot 9, bb 2, toCall 4.
    const ctx = buildDecisionContext(state(), "ai1") as Derived;
    expect(ctx.stackBB).toBe(74);
    expect(ctx.effectiveStackBB).toBe(60); // min(148, 120) / 2
    expect(ctx.spr).toBe(13.3); // 120 / 9
    expect(ctx.requiredEquityPct).toBe(31); // 4 / (9 + 4)
    expect(ctx.committed).toBeUndefined(); // shallow pot, tiny call
  });

  it("marks committed when SPR <= 2 or the call costs half the stack", () => {
    // SPR side: huge pot vs short stacks. me 40, opp 100, pot 60, call 20.
    const s = state({ pot: 60, currentBet: 24 });
    s.players[0].chips = 40;
    s.players[0].bet = 4;
    s.players[1].chips = 100;
    s.players[1].bet = 24;
    const sprSide = buildDecisionContext(s, "ai1") as Derived;
    expect(sprSide.spr).toBe(0.7); // 40 / 60
    expect(sprSide.committed).toBe(true);
    expect(sprSide.requiredEquityPct).toBe(25); // 20 / 80

    // toCall side: call >= 50% of stack while SPR still > 2.
    const t = state({ pot: 15, currentBet: 20 });
    t.players[0].chips = 40;
    t.players[0].bet = 0;
    t.players[1].chips = 100;
    t.players[1].bet = 20;
    const callSide = buildDecisionContext(t, "ai1") as Derived;
    expect(callSide.spr).toBe(2.7); // 40 / 15
    expect(callSide.committed).toBe(true);
    expect(callSide.requiredEquityPct).toBe(57); // 20 / 35
  });

  it("omits requiredEquityPct and committed when there is nothing to call", () => {
    const s = state({ currentBet: 0 });
    s.players[0].bet = 0;
    s.players[1].bet = 0;
    const ctx = buildDecisionContext(s, "ai1") as Derived;
    expect(ctx.requiredEquityPct).toBeUndefined();
    expect(ctx.committed).toBeUndefined();
    expect(ctx.stackBB).toBe(74);
  });
});

describe("deriveBettingMath capped pot odds", () => {
  type Derived = {
    toCall: number;
    pot: number;
    requiredEquityPct?: number;
    committed?: boolean;
  };

  it("caps toCall at the remaining stack and prices odds on the winnable pot", () => {
    // Opponent bets 100 into a 640 pot; hero has 12 chips left. The engine
    // only takes min(100, 12) and returns the 88 excess to the bettor.
    const s = state({ pot: 640, currentBet: 100 });
    s.players[0].chips = 12;
    s.players[0].bet = 0;
    s.players[1].bet = 100;
    const math = deriveBettingMath(s, "ai1");
    expect(math.toCallRaw).toBe(100);
    expect(math.toCall).toBe(12);
    expect(math.effectivePot).toBe(552); // 640 - 88 uncallable excess
    expect(math.requiredEquity).toBeCloseTo(12 / 564, 6);
    expect(math.committed).toBe(true); // call costs the whole remaining stack

    const ctx = buildDecisionContext(s, "ai1") as Derived;
    expect(ctx.toCall).toBe(12);
    expect(ctx.pot).toBe(640); // displayed pot stays the real pot
    expect(ctx.requiredEquityPct).toBe(2); // 12/564 ≈ 2.1%
    expect(ctx.committed).toBe(true);
  });

  it("matches the legacy formula exactly when the call is affordable", () => {
    // Default fixture: currentBet 4, pot 9, stack 148 — nothing to cap.
    const math = deriveBettingMath(state(), "ai1");
    expect(math.toCallRaw).toBe(4);
    expect(math.toCall).toBe(4);
    expect(math.effectivePot).toBe(9);
    expect(math.requiredEquity).toBeCloseTo(4 / 13, 6);
    expect(math.committed).toBe(false);
    const ctx = buildDecisionContext(state(), "ai1") as Derived;
    expect(ctx.toCall).toBe(4);
    expect(ctx.requiredEquityPct).toBe(31);
  });

  it("still flags commitment through the capped SPR side", () => {
    // Huge pot vs short stacks, small call: SPR path (regression of old
    // committed=true cases must not regress through effectivePot).
    const s = state({ pot: 60, currentBet: 24 });
    s.players[0].chips = 40;
    s.players[0].bet = 4;
    s.players[1].chips = 100;
    s.players[1].bet = 24;
    const math = deriveBettingMath(s, "ai1");
    expect(math.effectivePot).toBe(60);
    expect(math.spr).toBe(0.7);
    expect(math.committed).toBe(true);
    expect(math.requiredEquity).toBeCloseTo(0.25, 6);
  });
});

describe("buildDecisionContext initiative", () => {
  type Ctx = { initiative?: boolean };

  it("flags initiative when I was the last preflop raiser", () => {
    const s = state({
      actionLog: [
        "SB (h) posts 1",
        "BB (h) posts 2",
        "AI_XiaoZhi raise 6",
        "human2 call 4",
        "--- flop ---",
        "human2 check",
      ],
    });
    const ctx = buildDecisionContext(s, "ai1") as Ctx;
    expect(ctx.initiative).toBe(true);
  });

  it("omits initiative when an opponent was the last preflop raiser", () => {
    const s = state({
      actionLog: [
        "SB (h) posts 1",
        "BB (h) posts 2",
        "human2 raise 6",
        "AI_XiaoZhi call 4",
        "--- flop ---",
      ],
    });
    expect((buildDecisionContext(s, "ai1") as Ctx).initiative).toBeUndefined();
  });

  it("omits initiative in limped pots and during preflop", () => {
    const limp = state({
      actionLog: ["SB (h) posts 1", "BB (h) posts 2", "--- flop ---"],
    });
    expect(
      (buildDecisionContext(limp, "ai1") as Ctx).initiative,
    ).toBeUndefined();

    const pf = state({
      phase: "preflop",
      actionLog: ["SB (h) posts 1", "BB (h) posts 2", "AI_XiaoZhi raise 6"],
    });
    expect((buildDecisionContext(pf, "ai1") as Ctx).initiative).toBeUndefined();
  });
});

describe("GTO_SYSTEM_PROMPT", () => {
  it("declares the policy distribution output contract and all five actions", () => {
    expect(GTO_SYSTEM_PROMPT).toContain("混合策略分布");
    expect(GTO_SYSTEM_PROMPT).toContain(
      '{"options":[{"action":"raise","size":"2/3","weight":45}',
    );
    expect(GTO_SYSTEM_PROMPT).toContain("fold（弃牌）");
    expect(GTO_SYSTEM_PROMPT).toContain("allin（全下）");
  });

  it("mandates the fixed sizing ladder instead of free-form amounts", () => {
    expect(GTO_SYSTEM_PROMPT).toContain("size 尺度档位");
    expect(GTO_SYSTEM_PROMPT).toContain("不要输出具体筹码数字");
    // Postflop pot-fraction tiers and preflop multipliers.
    for (const token of ['"1/3"', '"1/2"', '"2/3"', '"pot"', '"1.5x"']) {
      expect(GTO_SYSTEM_PROMPT).toContain(token);
    }
    for (const token of ['"2.5x"', '"3x"', '"4x"']) {
      expect(GTO_SYSTEM_PROMPT).toContain(token);
    }
    // Server-side legality collapse is advertised so the model picks intent.
    expect(GTO_SYSTEM_PROMPT).toContain("坍缩");
    // The free-form amount contract is gone.
    expect(GTO_SYSTEM_PROMPT).not.toContain("本轮你要额外投入的筹码数");
    expect(GTO_SYSTEM_PROMPT).not.toContain('"amount":60');
  });

  it("forbids folding a free check and allows pure strategies", () => {
    expect(GTO_SYSTEM_PROMPT).not.toContain("至少 2 个选项");
    expect(GTO_SYSTEM_PROMPT).not.toContain("85%");
    expect(GTO_SYSTEM_PROMPT).not.toContain("90/10 伪分布");
    expect(GTO_SYSTEM_PROMPT).not.toContain("check\",\"weight\":85");
    expect(GTO_SYSTEM_PROMPT).toContain(
      "当 toCall === 0（可免费过牌）时，严禁将 fold 放入选项",
    );
    // Pure-strategy output is explicitly allowed.
    expect(GTO_SYSTEM_PROMPT).toContain("允许纯策略输出");
    expect(GTO_SYSTEM_PROMPT).toContain("weight: 100");
  });

  it("requires thought and plan before the options", () => {
    expect(GTO_SYSTEM_PROMPT).toContain("先分析再决策");
    expect(GTO_SYSTEM_PROMPT).toContain("thought");
    expect(GTO_SYSTEM_PROMPT).toContain("plan");
    expect(GTO_SYSTEM_PROMPT).toContain("handAnalysis");
    expect(GTO_SYSTEM_PROMPT).toContain("myPreviousPlans");
  });
});

describe("positionOf", () => {
  it("maps every table size from the button backwards", () => {
    expect([0, 1].map((i) => positionOf(i, 0, 2))).toEqual(["BTN", "BB"]);
    expect([0, 1, 2].map((i) => positionOf(i, 0, 3))).toEqual([
      "BTN",
      "SB",
      "BB",
    ]);
    expect([0, 1, 2, 3].map((i) => positionOf(i, 0, 4))).toEqual([
      "BTN",
      "SB",
      "BB",
      "CO",
    ]);
    expect([0, 1, 2, 3, 4].map((i) => positionOf(i, 0, 5))).toEqual([
      "BTN",
      "SB",
      "BB",
      "UTG",
      "CO",
    ]);
    // 6-max must include HJ and CO.
    const sixMax = [0, 1, 2, 3, 4, 5].map((i) => positionOf(i, 0, 6));
    expect(sixMax).toEqual(["BTN", "SB", "BB", "UTG", "HJ", "CO"]);
    expect(sixMax).toContain("HJ");
    expect(sixMax).toContain("CO");
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => positionOf(i, 0, 7))).toEqual([
      "BTN",
      "SB",
      "BB",
      "UTG",
      "MP",
      "HJ",
      "CO",
    ]);
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((i) => positionOf(i, 0, 8))).toEqual([
      "BTN",
      "SB",
      "BB",
      "UTG",
      "UTG+1",
      "MP",
      "HJ",
      "CO",
    ]);
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => positionOf(i, 0, 9))).toEqual(
      [
        "BTN",
        "SB",
        "BB",
        "UTG",
        "UTG+1",
        "MP",
        "LJ",
        "HJ",
        "CO",
      ],
    );
  });

  it("rotates with the dealer button", () => {
    // 6-max, dealer at index 2 → index 3 is SB, index 1 is CO.
    expect(positionOf(2, 2, 6)).toBe("BTN");
    expect(positionOf(3, 2, 6)).toBe("SB");
    expect(positionOf(1, 2, 6)).toBe("CO");
  });
});

describe("buildDecisionContext new situation fields", () => {
  it("includes opponent names/flags and never hole cards", () => {
    const s = state();
    s.players[1].isAi = false;
    s.players[1].hasActed = true;
    s.players[1].pledgedValue = 500;
    const ctx = buildDecisionContext(s, "ai1") as {
      opponents: Record<string, unknown>[];
    };
    const opp = ctx.opponents.find((o) => o.seat === 0)!;
    expect(opp.name).toBe("human2");
    expect(opp.isAi).toBe(false);
    expect(opp.hasActed).toBe(true);
    expect(opp.pledgedValue).toBe(500);
    expect(opp).not.toHaveProperty("cards");
    expect(opp).not.toHaveProperty("holeCards");
    // Folded opponent without a pledge omits pledgedValue entirely.
    const folded = ctx.opponents.find((o) => o.seat === 1)!;
    expect(folded.pledgedValue).toBeUndefined();
  });

  it("exposes multiway / active count / positions to act", () => {
    const ctx = buildDecisionContext(state(), "ai1") as {
      activePlayersCount: number;
      isMultiway: boolean;
      playersLeftToAct: number;
      inPosition?: boolean;
    };
    // human3 is folded → 2 active players (ai1 + human2).
    expect(ctx.activePlayersCount).toBe(2);
    expect(ctx.isMultiway).toBe(false);
    // Only human2 is live, non-allin and hasn't acted yet.
    expect(ctx.playersLeftToAct).toBe(1);
    // Flop, dealer idx 0 = ai1 on the button → postflop order: idx1 (human2)
    // acts first, ai1 acts last → ai1 is in position.
    expect(ctx.inPosition).toBe(true);
    // With the button on idx1 (human2), ai1 acts first → out of position.
    const oop = state({ dealerIndex: 1 });
    expect(
      (buildDecisionContext(oop, "ai1") as { inPosition?: boolean })
        .inPosition,
    ).toBe(false);

    const multi = state();
    multi.players[2].folded = false;
    const ctxMulti = buildDecisionContext(multi, "ai1") as {
      isMultiway: boolean;
      activePlayersCount: number;
    };
    expect(ctxMulti.activePlayersCount).toBe(3);
    expect(ctxMulti.isMultiway).toBe(true);
  });

  it("marks inPosition when every live opponent acts before me postflop", () => {
    // Default fixture: dealer idx0 = ai1 button → every live opponent acts
    // before ai1 postflop → in position.
    const ctx = buildDecisionContext(state(), "ai1") as {
      inPosition?: boolean;
    };
    expect(ctx.inPosition).toBe(true);
    // Button at idx2 (folded human3) → order idx0 ai1 first, idx1 human2
    // second → ai1 out of position.
    const oop = buildDecisionContext(state({ dealerIndex: 2 }), "ai1") as {
      inPosition?: boolean;
    };
    expect(oop.inPosition).toBe(false);
    // Preflop omits inPosition entirely.
    const pf = state({ phase: "preflop", communityCards: [] });
    expect(buildDecisionContext(pf, "ai1")).not.toHaveProperty("inPosition");
  });

  it("injects deterministic handAnalysis when the hero has two cards", () => {
    const ctx = buildDecisionContext(state(), "ai1") as {
      handAnalysis?: { street: string; madeHand?: string; strengthTier: string };
    };
    expect(ctx.handAnalysis).toBeDefined();
    expect(ctx.handAnalysis!.street).toBe("postflop");
    // Ah Kd on Qs 7d 2c = overcards air.
    expect(ctx.handAnalysis!.madeHand).toBe("高牌(双高张Overcards)");
    expect(ctx.handAnalysis!.strengthTier).toBe("air");

    const noCards = state();
    noCards.players[0].cards = [];
    expect(buildDecisionContext(noCards, "ai1")).not.toHaveProperty(
      "handAnalysis",
    );
  });

  it("injects pledged items in the pot", () => {
    const s = state({
      pledgedItems: [
        {
          instanceId: "i1",
          itemId: "it1",
          name: "金表",
          icon: "⌚",
          slot: "wrist",
          value: 1000,
          pledgedByUserId: "u2",
          pledgedByUsername: "human2",
          street: "flop",
        },
      ],
    });
    const ctx = buildDecisionContext(s, "ai1") as {
      pledgedItemsInPot?: Record<string, unknown>[];
    };
    expect(ctx.pledgedItemsInPot).toEqual([
      { owner: "human2", name: "金表", value: 1000, street: "flop" },
    ]);
  });

  it("recognizes pledge aggression for initiative and facingBetFrom", () => {
    const s = state({
      actionLog: [
        "SB (h) posts 1",
        "BB (h) posts 2",
        "AI_XiaoZhi pledge 金表 (6)",
        "--- flop ---",
        "human2 pledge 金表 (4)",
      ],
    });
    const ctx = buildDecisionContext(s, "ai1") as {
      initiative?: boolean;
      facingBetFrom?: { name: string };
    };
    expect(ctx.initiative).toBe(true);
    expect(ctx.facingBetFrom?.name).toBe("human2");
  });
});

describe("buildDecisionContext opponent profiles", () => {
  const readyProfile = {
    userId: "u2",
    username: "human2",
    isAi: false,
    hands: 8,
    ready: true,
    stats: {
      hands: 8,
      vpip: 40,
      pfr: 25,
      threeBet: 10,
      af: 2.5,
      foldToRaise: 60,
      foldToCbet: 70,
      wtsd: 30,
    },
    note: "翻前偏紧，河牌爱抓诈唬",
  };

  it("omits profile fields when no profiles are passed", () => {
    const ctx = buildDecisionContext(state(), "ai1");
    expect(ctx).not.toHaveProperty("opponentProfiles");
    expect(ctx).not.toHaveProperty("opponentProfileGuidance");
  });

  it("injects ready profiles at the head of the context with guidance", () => {
    const ctx = buildDecisionContext(state(), "ai1", [readyProfile]);
    const keys = Object.keys(ctx);
    expect(keys[0]).toBe("opponentProfileGuidance");
    expect(keys[1]).toBe("opponentProfiles");
    const profiles = ctx.opponentProfiles as {
      name: string;
      stats: unknown;
      note: string;
    }[];
    expect(profiles).toHaveLength(1);
    expect(profiles[0].name).toBe("human2");
    expect(profiles[0].note).toBe("翻前偏紧，河牌爱抓诈唬");
  });

  it("filters out profiles below the sample threshold", () => {
    const coldProfile = {
      ...readyProfile,
      ready: false,
      stats: null,
      note: null,
    };
    const ctx = buildDecisionContext(state(), "ai1", [coldProfile]);
    expect(ctx).not.toHaveProperty("opponentProfiles");
  });

  it("never leaks hole cards through the profile section", () => {
    const ctx = buildDecisionContext(state(), "ai1", [readyProfile]);
    const serialized = JSON.stringify(ctx.opponentProfiles);
    expect(serialized).not.toMatch(/[2-9TJQKA][hdcs]\b/);
  });

  it("guidance is exploitative, not conservative", () => {
    const ctx = buildDecisionContext(state(), "ai1", [readyProfile]);
    const guidance = ctx.opponentProfileGuidance as string;
    expect(guidance).toContain("剥削");
    expect(guidance).toContain("剥削策略");
    expect(guidance).not.toContain("不要过度偏离");
    expect(guidance).not.toContain("仅供参考");
    expect(guidance).not.toContain("谨慎");
  });
});

describe("GTO_SYSTEM_PROMPT strategy sections", () => {
  it("covers the four GTO pillars", () => {
    expect(GTO_SYSTEM_PROMPT).toContain("GTO 核心支柱");
    expect(GTO_SYSTEM_PROMPT).toContain("无差异原则");
    expect(GTO_SYSTEM_PROMPT).toContain("范围平衡");
    expect(GTO_SYSTEM_PROMPT).toContain("极化与线性");
    expect(GTO_SYSTEM_PROMPT).toContain("最低防守频率");
    expect(GTO_SYSTEM_PROMPT).toContain("混合策略");
  });

  it("has a storyline-consistency chapter", () => {
    expect(GTO_SYSTEM_PROMPT).toContain("故事线一致性");
    expect(GTO_SYSTEM_PROMPT).toContain("价值线 / 诈唬线 / 控池线 / 放弃线");
  });

  it("has an exploit chapter with quantified rules incl. foldToCbet", () => {
    expect(GTO_SYSTEM_PROMPT).toContain("剥削策略（偏离 GTO）");
    expect(GTO_SYSTEM_PROMPT).toContain("foldToCbet ≥ 60%");
    expect(GTO_SYSTEM_PROMPT).toContain("foldToRaise ≥ 60%");
    expect(GTO_SYSTEM_PROMPT).toContain("WTSD ≥ 50%");
    expect(GTO_SYSTEM_PROMPT).toContain("stats.hands ≥ 15");
  });

  it("keeps the five-action set in the policy contract", () => {
    expect(GTO_SYSTEM_PROMPT).toContain(
      '{"options":[{"action":"raise","size":"2/3","weight":45}',
    );
  });

  it("has a short-stack push-or-fold chapter with position ranges", () => {
    expect(GTO_SYSTEM_PROMPT).toContain("短筹码策略（stackBB < 20）");
    expect(GTO_SYSTEM_PROMPT).toContain("push-or-fold");
    expect(GTO_SYSTEM_PROMPT).toContain("3-bet shove");
    expect(GTO_SYSTEM_PROMPT).toContain("check-shove");
  });

  it("uses the pre-bet pot for heads-up minimum defense frequency", () => {
    expect(GTO_SYSTEM_PROMPT).toContain("MDF = P / (P + B)");
    expect(GTO_SYSTEM_PROMPT).toContain("半池下注约 66.7%");
    expect(GTO_SYSTEM_PROMPT).not.toContain("1 - 底池/");
  });

  it("has a pot-commitment / SPR chapter tied to the context fields", () => {
    expect(GTO_SYSTEM_PROMPT).toContain("套池与 SPR");
    expect(GTO_SYSTEM_PROMPT).toContain("committed=true");
    expect(GTO_SYSTEM_PROMPT).toContain("requiredEquityPct");
    expect(GTO_SYSTEM_PROMPT).toContain("不要求继续投入");
  });

  it("allows re-evaluation after the flop and after resistance", () => {
    expect(GTO_SYSTEM_PROMPT).toContain("主动权（initiative）");
    expect(GTO_SYSTEM_PROMPT).toContain("选择持续下注或过牌");
    expect(GTO_SYSTEM_PROMPT).toContain("reassess");
    expect(GTO_SYSTEM_PROMPT).not.toContain("贯彻到底");
  });

  it("has a facing-allin chapter pricing the call by pot odds", () => {
    expect(GTO_SYSTEM_PROMPT).toContain("面对全下");
    expect(GTO_SYSTEM_PROMPT).toContain("满池约 33%");
    expect(GTO_SYSTEM_PROMPT).toContain("弱牌不能只因低 SPR 就跟注");
    expect(GTO_SYSTEM_PROMPT).not.toContain("默认跟注");
    expect(GTO_SYSTEM_PROMPT).toContain("跟注和加注分别评估");
  });

  it("has a reverse-exploit rule for aggressive bluff-heavy opponents", () => {
    expect(GTO_SYSTEM_PROMPT).toContain("AF ≥ 3");
    expect(GTO_SYSTEM_PROMPT).toContain("抓诈唬");
    expect(GTO_SYSTEM_PROMPT).toContain("河牌尤甚");
    expect(GTO_SYSTEM_PROMPT).toContain("facingBetFrom");
  });

  it("distinguishes all-live equity from the price of a call", () => {
    expect(GTO_SYSTEM_PROMPT).toContain("unenteredOpponents");
    expect(GTO_SYSTEM_PROMPT).toContain("不得把未行动者当作确定跟注者");
  });
});

describe("buildSystemPrompt", () => {
  const persona: AiPersonaView = {
    id: "p1",
    slug: "loose-aggressive",
    displayName: "松凶",
    styleLabel: "LAG",
    promptSection: "你是一名松凶（LAG）玩家。测试人格段落。",
    temperature: 0.9,
    bluffHintRate: 0.3,
    seedTemperature: 0.9,
    seedBluffHintRate: 0.3,
    evolvedAt: null,
  };

  it("returns the base prompt unchanged without a persona", () => {
    expect(buildSystemPrompt()).toBe(GTO_SYSTEM_PROMPT);
    expect(buildSystemPrompt(null)).toBe(GTO_SYSTEM_PROMPT);
  });

  it("appends the persona section last with a conflict rule", () => {
    const prompt = buildSystemPrompt(persona);
    expect(prompt).toContain("## 你的人格设定");
    expect(prompt).toContain(persona.promptSection);
    const personaIdx = prompt.indexOf(persona.promptSection);
    const frameworkIdx = prompt.indexOf("## 决策原则");
    expect(personaIdx).toBeGreaterThan(frameworkIdx);
    expect(personaIdx).toBeGreaterThan(prompt.indexOf("## 剥削策略"));
    // Conflict rule: frequency → persona, format → framework.
    expect(prompt).toContain("频率类指令");
    expect(prompt).toContain("以人格为准");
  });

  it("keeps commitment advisory even with a persona", () => {
    const prompt = buildSystemPrompt(persona);
    expect(prompt).not.toContain("默认跟注");
    expect(prompt).toContain("所有人格都可以根据实际范围与价格选择纯弃牌");
  });

  it("keeps the output contract intact in persona prompts", () => {
    const prompt = buildSystemPrompt(persona);
    expect(prompt).toContain(
      '{"options":[{"action":"raise","size":"2/3","weight":45}',
    );
  });
});

describe("output spec switching", () => {
  it("reverts to the legacy single-action contract when the switch is off", () => {
    const prev = config.aiPolicyEnabled;
    config.aiPolicyEnabled = false;
    try {
      const prompt = buildSystemPrompt();
      expect(prompt).toContain(
        '{"action":"fold|check|call|raise|allin","size":"1/2"}',
      );
      expect(prompt).not.toContain('"options"');
      // Legacy mode uses the same sizing ladder.
      expect(prompt).toContain("size 尺度档位");
      // Strategy framework is shared by both modes.
      expect(prompt).toContain("GTO 核心支柱");
    } finally {
      config.aiPolicyEnabled = prev;
    }
  });
});

describe("buildDecisionContext equityHint", () => {
  it("injects the hint when provided and omits it otherwise", () => {
    const hint = { equityPct: 63, basis: "vpip-range" as const, opponents: 1 };
    const ctx = buildDecisionContext(
      state(),
      "ai1",
      undefined,
      undefined,
      undefined,
      hint,
    );
    expect(ctx.equityHint).toEqual(hint);
    expect(buildDecisionContext(state(), "ai1")).not.toHaveProperty(
      "equityHint",
    );
  });
});

describe("buildDecisionContext facingBetFrom", () => {
  type Ctx = {
    facingBetFrom?: {
      name: string;
      stats?: Record<string, unknown>;
      note?: string;
    };
  };

  const lagProfile = {
    userId: "u2",
    username: "human2",
    isAi: false,
    hands: 20,
    ready: true,
    stats: {
      hands: 20,
      vpip: 45,
      pfr: 30,
      threeBet: 18,
      af: 3.5,
      foldToRaise: 25,
      foldToCbet: 40,
      wtsd: 35,
    },
    note: "松凶，诈唬偏多",
  };

  it("names the current bettor with no stats when no profile is ready", () => {
    // Default fixture: flop, human2 bet 4 = currentBet.
    const ctx = buildDecisionContext(state(), "ai1") as Ctx;
    expect(ctx.facingBetFrom).toEqual({ name: "human2" });
  });

  it("attaches the aggression stats subset and note from a ready profile", () => {
    const ctx = buildDecisionContext(state(), "ai1", [lagProfile]) as Ctx;
    expect(ctx.facingBetFrom).toEqual({
      name: "human2",
      stats: {
        hands: 20,
        vpip: 45,
        pfr: 30,
        threeBet: 18,
        af: 3.5,
        foldToRaise: 25,
        wtsd: 35,
      },
      note: "松凶，诈唬偏多",
    });
  });

  it("omits the field when nothing is being faced", () => {
    const s = state({ currentBet: 0 });
    s.players[0].bet = 0;
    s.players[1].bet = 0;
    const ctx = buildDecisionContext(s, "ai1") as Ctx;
    expect(ctx.facingBetFrom).toBeUndefined();
  });

  it("picks the last raiser of the current street in multiway action", () => {
    const s = state({
      actionLog: [
        "SB (h) posts 1",
        "BB (h) posts 2",
        "AI_XiaoZhi raise 6",
        "human2 call 4",
        "human3 call 4",
        "--- flop ---",
        "human3 check",
        "AI_XiaoZhi check",
        "human2 raise 10",
        "human3 call 10",
      ],
    });
    s.players[1].bet = 10;
    s.players[2].bet = 10;
    s.players[2].folded = false;
    s.currentBet = 10;
    const ctx = buildDecisionContext(s, "ai1") as Ctx;
    expect(ctx.facingBetFrom?.name).toBe("human2");
  });

  it("stays name-only when the bettor's profile is below threshold", () => {
    const cold = { ...lagProfile, ready: false, stats: null, note: null };
    const ctx = buildDecisionContext(state(), "ai1", [cold]) as Ctx;
    expect(ctx.facingBetFrom).toEqual({ name: "human2" });
  });
});
