import { describe, it, expect } from "vitest";
import { PokerEngine } from "../poker/engine.js";
import type {
  Card,
  ItemSettlement,
  PledgedItemInput,
  Rank,
  Suit,
} from "../poker/types.js";

function card(rank: Rank, suit: Suit): Card {
  return { rank, suit };
}

function makeEngine(chips: number[], smallBlind = 1000, bigBlind = 2000) {
  const players = chips.map((c, i) => ({
    userId: `u${i}`,
    username: `P${i}`,
    seatIndex: i,
    chips: c,
  }));
  const broadcasts: { type: string; payload: unknown }[] = [];
  const engine = new PokerEngine(
    players,
    smallBlind,
    bigBlind,
    0,
    (type, payload) => {
      broadcasts.push({ type, payload });
    },
  );
  return { engine, broadcasts };
}

interface ResultPayload {
  winners: { userId: string; amount: number }[];
  refunds: { userId: string; amount: number }[];
  showdownCards: Record<string, Card[]>;
  handNames: Record<string, string>;
  reason: string;
  itemSettlements?: ItemSettlement[];
}

function lastResult(
  broadcasts: { type: string; payload: unknown }[],
): ResultPayload {
  const results = broadcasts.filter((b) => b.type === "poker:hand_result");
  expect(results.length).toBe(1);
  return results[0].payload as ResultPayload;
}

function totalChips(engine: PokerEngine): number {
  return engine.getState().players.reduce((sum, p) => sum + p.chips, 0);
}

function retainedItemValue(settlements?: ItemSettlement[]): number {
  return (settlements ?? [])
    .filter((s) => s.action !== "liquidate")
    .reduce((sum, s) => sum + s.value, 0);
}

// 手前总资产 = 手前筹码 + 押出物品原价；手后总资产 = 手后筹码 + 未折算回收的
// 物品原价（transfer/return 仍留在玩家手中，liquidate 已等值折算为筹码）。
function expectConserved(
  initialChips: number,
  pledgedItems: PledgedItemInput[],
  engine: PokerEngine,
  result: ResultPayload,
) {
  const initialAssets =
    initialChips + pledgedItems.reduce((sum, item) => sum + item.value, 0);
  const finalAssets =
    totalChips(engine) + retainedItemValue(result.itemSettlements);
  expect(finalAssets).toBe(initialAssets);
}

const WATCH_100K: PledgedItemInput = {
  instanceId: "watch-100k",
  itemId: "wrist_submariner",
  name: "潜航者名表",
  icon: "⏱️",
  slot: "wrist",
  value: 100_000,
};

const WATCH_25K: PledgedItemInput = {
  instanceId: "watch-25k",
  itemId: "wrist_mechanical",
  name: "入门机械腕表",
  icon: "⌚",
  slot: "wrist",
  value: 25_000,
};

const SUNGLASSES_6K: PledgedItemInput = {
  instanceId: "sun-6k",
  itemId: "eyewear_designer",
  name: "设计师潮牌墨镜",
  icon: "👓",
  slot: "eyewear",
  value: 6_000,
};

const SUNGLASSES_2_5K: PledgedItemInput = {
  instanceId: "sun-2.5k",
  itemId: "eyewear_aviator",
  name: "经典飞行员墨镜",
  icon: "🕶️",
  slot: "eyewear",
  value: 2_500,
};

const CARD_GUARD_15K: PledgedItemInput = {
  instanceId: "guard-15k",
  itemId: "card_guard_gold",
  name: "纯金龙纹压牌器",
  icon: "🐉",
  slot: "card_guard",
  value: 15_000,
};

const GOLD_SUNGLASSES_18K: PledgedItemInput = {
  instanceId: "sun-18k",
  itemId: "eyewear_gold",
  name: "金丝奢华墨镜",
  icon: "✨",
  slot: "eyewear",
  value: 18_000,
};

function checkDown(engine: PokerEngine) {
  let guard = 0;
  while (engine.getState().phase !== "settled" && guard++ < 20) {
    const state = engine.getState();
    const current = state.players[state.currentPlayerIndex];
    expect(current).toBeDefined();
    const actions = engine.getAvailableActionsForPlayer(current.userId);
    const check = actions.find((a) => a.type === "check");
    expect(check).toBeDefined();
    expect(engine.handleAction(current.userId, "check")).toBe(true);
  }
  expect(engine.getState().phase).toBe("settled");
}

describe("PokerEngine pledge: premium raise and automatic chip top-up", () => {
  it("pledges multiple items as a premium raise without change and reopens action", () => {
    const { engine, broadcasts } = makeEngine([50_000, 100_000, 100_000]);
    engine.startHand();
    const items = [
      { ...SUNGLASSES_6K, instanceId: "sun-a" },
      { ...SUNGLASSES_6K, instanceId: "sun-b" },
    ];
    const s = engine.getState();
    expect(s.currentBet - s.players[0].bet).toBe(2_000);

    expect(engine.canPlayerPledge("u0")).toBe(true);
    expect(engine.handlePledge("u0", items)).toBe(true);

    expect(s.players[0].chips).toBe(50_000);
    expect(s.players[0].bet).toBe(12_000);
    expect(s.players[0].totalBet).toBe(12_000);
    expect(s.players[0].pledgedValue).toBe(12_000);
    expect(s.currentBet).toBe(s.players[0].bet);
    expect(s.players[0].hasActed).toBe(true);
    expect(s.players[1].hasActed).toBe(false);
    expect(s.players[2].hasActed).toBe(false);
    expect(s.pledgedItems).toHaveLength(2);
    expect(s.pledgedItems.map((i) => i.instanceId)).toEqual([
      "sun-a",
      "sun-b",
    ]);
    expect(s.actionLog.at(-1)).toContain("pledge");

    expect(engine.handleAction("u1", "fold")).toBe(true);
    expect(engine.handleAction("u2", "fold")).toBe(true);
    const result = lastResult(broadcasts);
    expectConserved(250_000, items, engine, result);
    expect(result.itemSettlements?.every((i) => i.action === "return")).toBe(
      true,
    );
  });

  it("tops up the shortfall with table chips when the pledge is below the call", () => {
    const { engine, broadcasts } = makeEngine([
      200_000, 100_000, 100_000,
    ], 25_000, 50_000);
    engine.startHand();
    const items = [CARD_GUARD_15K];
    const s = engine.getState();
    expect(s.currentBet - s.players[0].bet).toBe(50_000);

    expect(engine.handlePledge("u0", items)).toBe(true);

    expect(s.players[0].chips).toBe(165_000);
    expect(s.players[0].bet).toBe(50_000);
    expect(s.players[0].totalBet).toBe(50_000);
    expect(s.players[0].pledgedValue).toBe(15_000);
    expect(s.players[0].allIn).toBe(false);

    expect(engine.handleAction("u1", "fold")).toBe(true);
    expect(engine.handleAction("u2", "fold")).toBe(true);
    const result = lastResult(broadcasts);
    expectConserved(400_000, items, engine, result);
  });

  it("uses all remaining chips and marks all-in when chips cannot cover the shortfall", () => {
    const { engine, broadcasts } = makeEngine([
      10_000, 100_000, 100_000,
    ], 25_000, 50_000);
    engine.startHand();
    const items = [CARD_GUARD_15K];
    const s = engine.getState();

    expect(engine.handlePledge("u0", items)).toBe(true);

    expect(s.players[0].chips).toBe(0);
    expect(s.players[0].bet).toBe(25_000);
    expect(s.players[0].totalBet).toBe(25_000);
    expect(s.players[0].pledgedValue).toBe(15_000);
    expect(s.players[0].allIn).toBe(true);

    expect(engine.handleAction("u1", "call")).toBe(true);
    expect(engine.handleAction("u2", "check")).toBe(true);
    checkDown(engine);
    const result = lastResult(broadcasts);
    expectConserved(210_000, items, engine, result);
  });
});

describe("PokerEngine pledge: fold-win item flow", () => {
  it("returns the winner's own pledged item and pays only opponent chips", () => {
    const { engine, broadcasts } = makeEngine([500_000, 500_000]);
    engine.startHand();
    const items = [WATCH_100K];
    expect(engine.handlePledge("u0", items)).toBe(true);
    expect(engine.handleAction("u1", "fold")).toBe(true);

    const result = lastResult(broadcasts);
    expect(result.reason).toBe("fold");
    expect(result.winners).toEqual([{ userId: "u0", amount: 103_000 }]);
    expect(result.itemSettlements).toEqual([
      expect.objectContaining({
        instanceId: "watch-100k",
        fromUserId: "u0",
        toUserId: "u0",
        action: "return",
        reason: "fold_win",
      }),
    ]);
    const s = engine.getState();
    expect(s.players[0].chips).toBe(502_000);
    expect(s.players[1].chips).toBe(498_000);
    expectConserved(1_000_000, items, engine, result);
  });

  it("transfers the loser's pledged item to the winner and deducts its value from chip payout", () => {
    const { engine, broadcasts } = makeEngine([500_000, 500_000]);
    engine.startHand();
    const items = [GOLD_SUNGLASSES_18K];
    expect(engine.handlePledge("u0", items)).toBe(true);
    expect(engine.handleAction("u1", "raise", 34_000)).toBe(true);
    expect(engine.handleAction("u0", "fold")).toBe(true);

    const result = lastResult(broadcasts);
    expect(result.reason).toBe("fold");
    expect(result.winners).toEqual([{ userId: "u1", amount: 55_000 }]);
    expect(result.itemSettlements).toEqual([
      expect.objectContaining({
        instanceId: "sun-18k",
        fromUserId: "u0",
        toUserId: "u1",
        action: "transfer",
        reason: "fold_win",
      }),
    ]);
    const s = engine.getState();
    // Pot 55,000 includes the 18,000 item; only 37,000 is paid as chips.
    expect(s.players[1].chips).toBe(501_000);
    expect(s.players[0].chips).toBe(499_000);
    expectConserved(1_000_000, items, engine, result);
  });
});

describe("PokerEngine pledge: showdown settlement", () => {
  it("transfers all pledged items to the single showdown winner", () => {
    const { engine, broadcasts } = makeEngine([500_000, 500_000]);
    engine.startHand();
    const s = engine.getState();
    s.players[0].cards = [card("2", "diamonds"), card("7", "clubs")];
    s.players[1].cards = [card("A", "hearts"), card("K", "hearts")];
    (engine as unknown as { deck: Card[] }).deck = [
      card("Q", "hearts"),
      card("J", "hearts"),
      card("10", "hearts"),
      card("3", "clubs"),
      card("8", "diamonds"),
    ];
    const items = [
      { ...WATCH_100K, instanceId: "watch-100k" },
      { ...SUNGLASSES_2_5K, instanceId: "sun-2.5k" },
    ];

    expect(engine.handlePledge("u0", items)).toBe(true);
    expect(engine.handleAction("u1", "call")).toBe(true);
    checkDown(engine);

    const result = lastResult(broadcasts);
    expect(result.reason).toBe("showdown");
    expect(result.winners).toEqual([{ userId: "u1", amount: 207_000 }]);
    expect(result.itemSettlements).toEqual([
      expect.objectContaining({
        instanceId: "watch-100k",
        fromUserId: "u0",
        toUserId: "u1",
        action: "transfer",
        reason: "showdown_win",
      }),
      expect.objectContaining({
        instanceId: "sun-2.5k",
        fromUserId: "u0",
        toUserId: "u1",
        action: "transfer",
        reason: "showdown_win",
      }),
    ]);
    expect(engine.getState().players[0].chips).toBe(499_000);
    expect(engine.getState().players[1].chips).toBe(501_000);
    expectConserved(1_000_000, items, engine, result);
  });

  it("liquidates pledged items back to the shop on a split pot", () => {
    const { engine, broadcasts } = makeEngine([500_000, 500_000]);
    engine.startHand();
    const s = engine.getState();
    s.players[0].cards = [card("2", "diamonds"), card("3", "clubs")];
    s.players[1].cards = [card("4", "diamonds"), card("5", "clubs")];
    (engine as unknown as { deck: Card[] }).deck = [
      card("A", "spades"),
      card("K", "spades"),
      card("Q", "spades"),
      card("J", "spades"),
      card("10", "spades"),
    ];
    const items = [WATCH_100K];

    expect(engine.handlePledge("u0", items)).toBe(true);
    expect(engine.handleAction("u1", "call")).toBe(true);
    checkDown(engine);

    const result = lastResult(broadcasts);
    expect(result.reason).toBe("showdown");
    expect(result.winners.map((w) => w.userId).sort()).toEqual(["u0", "u1"]);
    for (const w of result.winners) expect(w.amount).toBe(101_000);
    expect(result.itemSettlements).toEqual([
      expect.objectContaining({
        instanceId: "watch-100k",
        fromUserId: "u0",
        toUserId: null,
        action: "liquidate",
        reason: "split_pot",
      }),
    ]);
    const settled = engine.getState();
    expect(settled.players[0].chips).toBe(600_000);
    expect(settled.players[1].chips).toBe(500_000);
    expectConserved(1_000_000, items, engine, result);
  });

  it("liquidates a high-value item when a short side pot cannot cover it", () => {
    const { engine, broadcasts } = makeEngine([500_000, 30_000], 0, 0);
    engine.startHand();
    const s = engine.getState();
    s.players[0].cards = [card("2", "diamonds"), card("7", "clubs")];
    s.players[1].cards = [card("A", "hearts"), card("K", "hearts")];
    (engine as unknown as { deck: Card[] }).deck = [
      card("Q", "hearts"),
      card("J", "hearts"),
      card("10", "hearts"),
      card("3", "clubs"),
      card("8", "diamonds"),
    ];
    const items = [WATCH_100K];

    expect(engine.handlePledge("u0", items)).toBe(true);
    expect(engine.handleAction("u1", "allin", 30_000)).toBe(true);
    expect(engine.getState().phase).toBe("settled");

    const result = lastResult(broadcasts);
    expect(result.reason).toBe("showdown");
    expect(result.winners).toEqual([{ userId: "u1", amount: 60_000 }]);
    expect(result.refunds).toEqual([{ userId: "u0", amount: 70_000 }]);
    expect(result.itemSettlements).toEqual([
      expect.objectContaining({
        instanceId: "watch-100k",
        fromUserId: "u0",
        toUserId: null,
        action: "liquidate",
        reason: "short_pot",
      }),
    ]);
    const settled = engine.getState();
    expect(settled.players[0].chips).toBe(570_000);
    expect(settled.players[1].chips).toBe(60_000);
    expectConserved(530_000, items, engine, result);
  });

  it("marks a transfer back to the original owner as reclaimed", () => {
    const players = [
      { userId: "ai", username: "AI", seatIndex: 0, chips: 500_000 },
      { userId: "h1", username: "Alice", seatIndex: 1, chips: 500_000 },
    ];
    const broadcasts: { type: string; payload: unknown }[] = [];
    const engine = new PokerEngine(
      players,
      1_000,
      2_000,
      0,
      (type, payload) => {
        broadcasts.push({ type, payload });
      },
    );
    engine.startHand();
    const s = engine.getState();
    s.players[0].cards = [card("2", "diamonds"), card("7", "clubs")];
    s.players[1].cards = [card("A", "hearts"), card("K", "hearts")];
    (engine as unknown as { deck: Card[] }).deck = [
      card("Q", "hearts"),
      card("J", "hearts"),
      card("10", "hearts"),
      card("3", "clubs"),
      card("8", "diamonds"),
    ];
    const items: PledgedItemInput[] = [
      {
        ...WATCH_100K,
        instanceId: "watch-h1",
        originalOwnerId: "h1",
        originalOwnerName: "Alice",
      },
    ];

    expect(engine.handlePledge("ai", items)).toBe(true);
    expect(engine.handleAction("h1", "call")).toBe(true);
    checkDown(engine);

    const result = lastResult(broadcasts);
    expect(result.reason).toBe("showdown");
    expect(result.itemSettlements).toEqual([
      expect.objectContaining({
        action: "transfer",
        fromUserId: "ai",
        toUserId: "h1",
        reclaimed: true,
        originalOwnerId: "h1",
        originalOwnerName: "Alice",
      }),
    ]);
    expectConserved(1_000_000, items, engine, result);
  });

  it("refunds the big item and transfers the smaller item in a mixed short side pot", () => {
    const { engine, broadcasts } = makeEngine(
      [500_000, 30_000],
      5_000,
      10_000,
    );
    engine.startHand();
    const s = engine.getState();
    s.players[0].cards = [card("2", "diamonds"), card("7", "clubs")];
    s.players[1].cards = [card("A", "hearts"), card("K", "hearts")];
    (engine as unknown as { deck: Card[] }).deck = [
      card("Q", "hearts"),
      card("J", "hearts"),
      card("10", "hearts"),
      card("3", "clubs"),
      card("8", "diamonds"),
    ];
    const items = [WATCH_100K, WATCH_25K];

    expect(engine.handlePledge("u0", items)).toBe(true);
    expect(engine.handleAction("u1", "allin", 20_000)).toBe(true);
    expect(engine.getState().phase).toBe("settled");

    const result = lastResult(broadcasts);
    expect(result.reason).toBe("showdown");
    expect(result.itemSettlements).toEqual([
      expect.objectContaining({
        instanceId: "watch-100k",
        fromUserId: "u0",
        toUserId: "u0",
        action: "return",
        reason: "uncalled_refund",
      }),
      expect.objectContaining({
        instanceId: "watch-25k",
        fromUserId: "u0",
        toUserId: "u1",
        action: "transfer",
        reason: "showdown_win",
      }),
    ]);
    const settled = engine.getState();
    expect(settled.players[0].chips).toBe(495_000);
    expect(settled.players[1].chips).toBe(35_000);
    expectConserved(530_000, items, engine, result);
  });
});

describe("PokerEngine pledge: validation and compatibility", () => {
  it("rejects illegal pledges without changing state", () => {
    // Non-turn.
    {
      const { engine } = makeEngine([50_000, 50_000, 50_000]);
      engine.startHand();
      const before = JSON.stringify(engine.getState());
      expect(engine.handlePledge("u1", [SUNGLASSES_6K])).toBe(false);
      expect(JSON.stringify(engine.getState())).toBe(before);
    }
    // Empty array.
    {
      const { engine } = makeEngine([50_000, 50_000]);
      engine.startHand();
      const before = JSON.stringify(engine.getState());
      expect(engine.handlePledge("u0", [])).toBe(false);
      expect(JSON.stringify(engine.getState())).toBe(before);
    }
    // Duplicate instanceId.
    {
      const { engine } = makeEngine([50_000, 50_000]);
      engine.startHand();
      const before = JSON.stringify(engine.getState());
      expect(
        engine.handlePledge("u0", [
          { ...SUNGLASSES_6K, instanceId: "dup" },
          { ...SUNGLASSES_6K, instanceId: "dup" },
        ]),
      ).toBe(false);
      expect(JSON.stringify(engine.getState())).toBe(before);
    }
    // Already pledged instanceId.
    {
      const { engine } = makeEngine([50_000, 50_000]);
      engine.startHand();
      expect(engine.handlePledge("u0", [SUNGLASSES_6K])).toBe(true);
      engine.getState().currentPlayerIndex = 0;
      const before = JSON.stringify(engine.getState());
      expect(engine.handlePledge("u0", [SUNGLASSES_6K])).toBe(false);
      expect(JSON.stringify(engine.getState())).toBe(before);
    }
  });

  it("keeps normal no-item fold hands backward compatible", () => {
    const { engine, broadcasts } = makeEngine([1000, 1000], 1, 2);
    engine.startHand();
    expect(engine.handleAction("u0", "fold")).toBe(true);
    const result = lastResult(broadcasts);
    expect(result.winners).toEqual([{ userId: "u1", amount: 3 }]);
    expect(result.refunds).toEqual([]);
    expect(result.itemSettlements).toBeUndefined();
    expect(totalChips(engine)).toBe(2000);
  });

  it("keeps normal no-item showdown hands backward compatible", () => {
    const { engine, broadcasts } = makeEngine([1000, 1000], 1, 2);
    engine.startHand();
    const s = engine.getState();
    s.players[0].cards = [card("2", "diamonds"), card("7", "clubs")];
    s.players[1].cards = [card("A", "hearts"), card("K", "hearts")];
    (engine as unknown as { deck: Card[] }).deck = [
      card("Q", "hearts"),
      card("J", "hearts"),
      card("10", "hearts"),
      card("3", "clubs"),
      card("8", "diamonds"),
    ];
    expect(engine.handleAction("u0", "call")).toBe(true);
    expect(engine.handleAction("u1", "check")).toBe(true);
    checkDown(engine);
    const result = lastResult(broadcasts);
    expect(result.reason).toBe("showdown");
    expect(result.itemSettlements).toBeUndefined();
    expect(totalChips(engine)).toBe(2000);
  });
});
