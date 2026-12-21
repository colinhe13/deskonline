import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

interface MockItem {
  id: string;
  itemId: string;
  ownerId: string;
  purchasePrice: number;
  equipped: boolean;
  status: string;
  pledgedRoomId: string | null;
  pledgedHandId: string | null;
  originalOwnerId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface MockUser {
  id: string;
  username: string;
  points: number;
  isAi: boolean;
}

const store = vi.hoisted(() => ({
  items: new Map<string, MockItem>(),
  users: new Map<string, MockUser>(),
}));

const aiDecision = vi.hoisted(() => ({
  queue: [] as { action: string; amount?: number; wait?: Promise<void> }[],
}));

vi.mock("../ai/decision.js", () => ({
  decideAiAction: vi.fn(async () => {
    const next = aiDecision.queue.shift();
    if (next?.wait) await next.wait;
    return next ?? { action: "fold" };
  }),
}));

vi.mock("bcryptjs", () => ({
  default: {
    hash: vi.fn().mockResolvedValue("$2a$12$hashedpassword"),
    compare: vi.fn(),
  },
}));

vi.mock("../points/points.service.js", () => ({
  deductPoints: vi.fn().mockResolvedValue(undefined),
  addPoints: vi.fn().mockResolvedValue(undefined),
  getPoints: vi.fn().mockResolvedValue(2_000_000),
  createBuyInHold: vi.fn().mockResolvedValue(undefined),
  activateBuyInHold: vi.fn().mockResolvedValue(true),
  refundBuyInHold: vi.fn().mockResolvedValue(true),
  settleBuyInHold: vi.fn().mockResolvedValue(true),
  updateBuyInHoldAmount: vi.fn().mockResolvedValue(true),
  recoverUnsettledBuyInHolds: vi.fn().mockResolvedValue(0),
}));

vi.mock("../voice/livekit.service.js", () => ({
  livekitService: {
    getRoomName: () => "room",
    generateToken: async () => "token",
    getClientUrl: () => "ws://localhost:7880",
  },
}));

vi.mock("../ai/llm.client.js", () => ({
  callLlm: vi.fn().mockResolvedValue(null),
}));

vi.mock("../db/client.js", () => {
  function matches(
    row: Record<string, unknown>,
    where: Record<string, unknown> | undefined,
  ): boolean {
    if (!where) return true;
    for (const [key, expected] of Object.entries(where)) {
      if (expected === undefined) continue;
      if (expected === null) {
        if (row[key] !== null) return false;
        continue;
      }
      if (typeof expected === "object" && "in" in expected) {
        if (!(expected.in as unknown[]).includes(row[key])) return false;
        continue;
      }
      if (row[key] !== expected) return false;
    }
    return true;
  }

  const userItem = {
    findMany: vi.fn(async (args: { where?: Record<string, unknown> }) => {
      return [...store.items.values()]
        .filter((row) =>
          matches(row as unknown as Record<string, unknown>, args?.where),
        )
        .map((row) => ({ ...row }));
    }),
    findUnique: vi.fn(async (args: { where: { id: string } }) => {
      const row = store.items.get(args.where.id);
      return row ? { ...row } : null;
    }),
    updateMany: vi.fn(
      async (args: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const rows = [...store.items.values()].filter((row) =>
          matches(row as unknown as Record<string, unknown>, args.where),
        );
        for (const row of rows) Object.assign(row, args.data);
        return { count: rows.length };
      },
    ),
    update: vi.fn(
      async (args: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        const row = store.items.get(args.where.id);
        if (!row) throw new Error("ITEM_NOT_FOUND");
        Object.assign(row, args.data);
        return { ...row };
      },
    ),
    deleteMany: vi.fn(async (args: { where: Record<string, unknown> }) => {
      const rows = [...store.items.values()].filter((row) =>
        matches(row as unknown as Record<string, unknown>, args.where),
      );
      for (const row of rows) store.items.delete(row.id);
      return { count: rows.length };
    }),
    count: vi.fn(async (args: { where?: Record<string, unknown> }) => {
      return [...store.items.values()].filter((row) =>
        matches(row as unknown as Record<string, unknown>, args?.where),
      ).length;
    }),
  };

  const user = {
    findUnique: vi.fn(
      async (args: { where: { id?: string; username?: string } }) => {
        if (args.where.username !== undefined) {
          return (
            [...store.users.values()].find(
              (row) => row.username === args.where.username,
            ) ?? null
          );
        }
        if (args.where.id === undefined) return null;
        const row = store.users.get(args.where.id);
        return row ? { ...row } : null;
      },
    ),
    findMany: vi.fn(async (args: { where?: { id?: { in: string[] } } }) => {
      const ids = args?.where?.id?.in;
      return [...store.users.values()]
        .filter((row) => !ids || ids.includes(row.id))
        .map((row) => ({ ...row }));
    }),
    create: vi.fn(
      async (args: {
        data: {
          username: string;
          points?: number;
          isAi?: boolean;
          personaId?: string | null;
        };
      }) => {
        const id = `ai-${args.data.username}`;
        const row: MockUser = {
          id,
          username: args.data.username,
          points: args.data.points ?? 5_000_000,
          isAi: args.data.isAi ?? true,
        };
        store.users.set(id, row);
        return { ...row };
      },
    ),
    update: vi.fn(
      async (args: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = store.users.get(args.where.id);
        if (!row) throw new Error("USER_NOT_FOUND");
        Object.assign(row, args.data);
        return { ...row };
      },
    ),
    updateMany: vi.fn(async () => ({ count: 0 })),
  };

  const dailyBailout = {
    count: vi.fn(async () => 0),
  };

  const tx = { userItem, user, dailyBailout };

  return {
    prisma: {
      userItem,
      user,
      dailyBailout,
      aiPersona: {
        upsert: vi.fn(
          async (args: { create: Record<string, unknown> }) => ({
            id: `persona-${String(args.create.slug)}`,
            ...args.create,
          }),
        ),
      },
      aiLesson: {
        findMany: vi.fn(async () => []),
        updateMany: vi.fn(async () => ({ count: 0 })),
      },
      $transaction: vi.fn(
        async (callback: (client: typeof tx) => Promise<unknown>) =>
          callback(tx),
      ),
    },
  };
});

import { LobbyHandler } from "../lobby/lobby.handler.js";
import { roomManager } from "../lobby/room.manager.js";
import { Room } from "../lobby/room.js";
import { clearEconomyCacheForTests } from "../economy/economy.cache.js";
import { decideAiAction } from "../ai/decision.js";
import {
  ensureAiAccounts,
  findAiAccount,
  resetAiStateForTests,
} from "../ai/accounts.js";
import { config } from "../config.js";
import { profileStore } from "../ai/profiling/store.js";

const ORIGINAL_AI_ACCOUNTS = config.aiAccounts;

interface SentMessage {
  userId?: string;
  userIds?: string[];
  type: string;
  payload: unknown;
}

function makeFakeGateway() {
  const sent: SentMessage[] = [];
  return {
    sent,
    sendToUser: vi.fn((userId: string, type: string, payload: unknown) => {
      sent.push({ userId, type, payload });
    }),
    broadcast: vi.fn((userIds: string[], type: string, payload: unknown) => {
      sent.push({ userIds, type, payload });
    }),
    broadcastAll: vi.fn((type: string, payload: unknown) => {
      sent.push({ type, payload });
    }),
    requestLeaderboardRefresh: vi.fn(),
  };
}

function resetRoom(room: Room) {
  for (const seat of room.seats) {
    seat.userId = null;
    seat.username = null;
    seat.chips = 0;
    seat.buyIn = 0;
    seat.connected = false;
    seat.autoManaged = false;
    seat.confirmed = false;
    seat.isAi = false;
    seat.buyInHoldOperationId = null;
  }
  room.hostId = null;
  room.entryOrder = [];
  room.status = "waiting";
  room.autoResume = false;
  room.spectators = [];
  room.pendingSeatReservations = [];
  room.pendingLeaveUserIds = [];
  room.dealerSeatIndex = null;
}

function seedUser(id: string) {
  store.users.set(id, { id, username: id, points: 500_000, isAi: false });
}

function seedItem(
  id: string,
  itemId: string,
  ownerId: string,
  price: number,
) {
  store.items.set(id, {
    id,
    itemId,
    ownerId,
    purchasePrice: price,
    equipped: true,
    status: "owned",
    pledgedRoomId: null,
    pledgedHandId: null,
    originalOwnerId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

describe("lobby item pledge integration", () => {
  let gateway: ReturnType<typeof makeFakeGateway>;
  let handler: LobbyHandler;
  let room: Room;

  beforeEach(() => {
    vi.clearAllMocks();
    store.items.clear();
    store.users.clear();
    clearEconomyCacheForTests();
    gateway = makeFakeGateway();
    handler = new LobbyHandler(gateway as never);
    room = roomManager.getRoom("main")!;
    room.settings = {
      maxPlayers: 9,
      smallBlind: 1_000,
      bigBlind: 2_000,
      minBuyIn: 50_000,
      maxBuyIn: 300_000,
    };
    resetRoom(room);
    handler["engines"].clear();
    handler["engineGeneration"].clear();
    handler["roomCommandQueues"].clear();
    handler["disconnectedActionRooms"].clear();
    handler["roomHandIds"].clear();
    handler["pendingItemSettlementPromises"].clear();
    handler["aiPending"].clear();
    aiDecision.queue = [];
    profileStore.clearRoom(room.id);
    seedUser("h1");
    seedUser("h2");
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    config.aiAccounts = ORIGINAL_AI_ACCOUNTS;
    resetAiStateForTests();
    profileStore.clearRoom(room.id);
    handler["engines"].clear();
    handler["aiPending"].clear();
    resetRoom(room);
    clearEconomyCacheForTests();
  });

  async function flushMicrotasks(rounds = 30) {
    for (let i = 0; i < rounds; i++) {
      await Promise.resolve();
    }
  }

  function latestRoomStateFor(userId: string) {
    const states = gateway.sent.filter((m) => m.type === "room:state");
    for (let i = states.length - 1; i >= 0; i--) {
      const payload = states[i].payload as {
        room: { seats: { userId: string | null; equippedItems?: unknown[] }[] };
      };
      const seat = payload.room.seats.find((s) => s.userId === userId);
      if (seat) return seat;
    }
    return null;
  }

  function systemChatTexts(): string[] {
    return gateway.sent
      .filter((m) => m.type === "room:chat:message")
      .map(
        (m) =>
          (
            m.payload as {
              message: { userId: string; username: string; text: string };
            }
          ).message,
      )
      .filter((m) => m.userId === "system" && m.username === "牌桌播报")
      .map((m) => m.text);
  }

  function setupHeadsUp() {
    room.addPlayer("h1", "alice");
    room.confirmBuyIn("h1", 100_000);
    room.addPlayer("h2", "bob");
    room.confirmBuyIn("h2", 100_000);
    room.status = "playing";
    handler["startEngine"](room);
    return handler["engines"].get(room.id)!;
  }

  it("locks pledged items on poker:action pledge and persists settlement at hand end", async () => {
    vi.useFakeTimers();
    seedItem("i1", "eyewear_designer", "h1", 6_000);
    const engine = setupHeadsUp();
    expect(engine.getState().players[engine.getState().currentPlayerIndex].userId).toBe(
      "h1",
    );

    await handler.handleMessage("h1", "alice", "poker:action", {
      action: "pledge",
      itemInstanceIds: ["i1"],
    });

    const pledgedRow = store.items.get("i1")!;
    expect(pledgedRow.status).toBe("pledged");
    expect(pledgedRow.pledgedRoomId).toBe(room.id);
    expect(pledgedRow.pledgedHandId).toBe(handler["roomHandIds"].get(room.id));
    const state = engine.getState();
    expect(state.pledgedItems).toHaveLength(1);
    expect(state.pledgedItems[0]).toMatchObject({
      instanceId: "i1",
      pledgedByUserId: "h1",
      pledgedByUsername: "alice",
      value: 6_000,
    });
    expect(state.players[0].pledgedValue).toBe(6_000);
    expect(state.players[0].chips).toBe(99_000);
    expect(state.currentBet).toBe(7_000);
    expect(
      gateway.sent.some(
        (m) =>
          m.type === "room:state" && (m.userIds ?? []).includes("h1"),
      ),
    ).toBe(true);
    expect(
      gateway.sent.some(
        (m) => m.type === "economy:updated" && m.userId === "h1",
      ),
    ).toBe(true);

    await handler.handleMessage("h2", "bob", "poker:action", {
      action: "fold",
    });
    expect(engine.getState().phase).toBe("settled");

    const handResult = gateway.sent.find((m) => m.type === "poker:hand_result");
    expect(handResult).toBeDefined();
    expect(
      (handResult!.payload as { itemSettlements: unknown[] }).itemSettlements,
    ).toEqual([
      expect.objectContaining({
        instanceId: "i1",
        fromUserId: "h1",
        toUserId: "h1",
        action: "return",
        reason: "fold_win",
      }),
    ]);

    const pending = handler["pendingItemSettlementPromises"].get(room.id);
    expect(pending).toBeDefined();
    await pending;

    const settledRow = store.items.get("i1")!;
    expect(settledRow.status).toBe("owned");
    expect(settledRow.ownerId).toBe("h1");
    expect(settledRow.equipped).toBe(true);
    expect(settledRow.pledgedRoomId).toBeNull();
    expect(settledRow.pledgedHandId).toBeNull();
    expect(
      gateway.sent.some(
        (m) =>
          m.type === "economy:updated" &&
          (m.userIds ?? []).includes("h1"),
      ),
    ).toBe(true);
  });

  it("runs the AI trophy, AI pledge broadcast, and human revenge reclaim loop end to end", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
    config.aiAccounts = "AI_XiaoMei";
    resetAiStateForTests();
    await ensureAiAccounts();
    const ai = findAiAccount("AI_XiaoMei");
    expect(ai).not.toBeNull();
    expect(ai).toBeTruthy();
    store.users.get("h1")!.username = "alice";
    seedItem("trophy", "eyewear_gold", "h1", 18_000);

    room.addPlayer("h1", "alice");
    room.confirmBuyIn("h1", 100_000);
    await handler.handleMessage("h1", "alice", "ai:add", { count: 1 });
    room.confirmBuyIn(ai!.id, 100_000);
    room.hostId = "h1";
    room.status = "playing";

    // Phase 1: human pledges, AI calls/checks, human folds -> AI steals the item.
    aiDecision.queue = [{ action: "call" }, { action: "check" }];
    handler["startEngine"](room);
    const firstEngine = handler["engines"].get(room.id)!;
    expect(
      firstEngine.getState().players[firstEngine.getState().currentPlayerIndex]
        .userId,
    ).toBe("h1");

    await handler.handleMessage("h1", "alice", "poker:action", {
      action: "pledge",
      itemInstanceIds: ["trophy"],
    });
    await flushMicrotasks();
    expect(store.items.get("trophy")!.status).toBe("pledged");
    expect(firstEngine.getState().phase).toBe("flop");
    expect(
      firstEngine.getState().players[firstEngine.getState().currentPlayerIndex]
        .userId,
    ).toBe("h1");

    await handler.handleMessage("h1", "alice", "poker:action", {
      action: "fold",
    });
    const firstSettle = handler["pendingItemSettlementPromises"].get(room.id);
    expect(firstSettle).toBeDefined();
    await firstSettle;
    await flushMicrotasks();

    const costume = [
      expect.objectContaining({ itemId: "earring_ruby", price: 0 }),
      expect.objectContaining({ itemId: "wrist_pearl", price: 0 }),
    ];
    const stolen = store.items.get("trophy")!;
    expect(stolen.ownerId).toBe(ai!.id);
    expect(stolen.originalOwnerId).toBe("h1");
    expect(stolen.equipped).toBe(true);
    expect(stolen.status).toBe("owned");
    expect(systemChatTexts()).toContain(
      "😈 小美 收下并装备了 alice 的 ♦︎香槟金圆镜，等它下次押上桌再夺回来！",
    );
    expect(latestRoomStateFor(ai!.id)?.equippedItems).toEqual([
      expect.objectContaining({
        instanceId: "trophy",
        originalOwnerName: "alice",
      }),
      ...costume,
    ]);

    // Phase 2: AI returns wearing the trophy; hold its first decision so we can
    // assert the new hand starts with the AI visibly equipped.
    let releaseAiDecision!: () => void;
    const aiDecisionGate = new Promise<void>((resolve) => {
      releaseAiDecision = resolve;
    });
    aiDecision.queue = [
      { action: "raise", amount: 18_000, wait: aiDecisionGate },
      { action: "fold" },
    ];
    const gen1 = handler["engineGeneration"].get(room.id)!;
    await handler["handleHandEnd"](room, gen1);
    const secondEngine = handler["engines"].get(room.id)!;
    expect(latestRoomStateFor(ai!.id)?.equippedItems).toEqual([
      expect.objectContaining({
        instanceId: "trophy",
        originalOwnerName: "alice",
      }),
      ...costume,
    ]);

    releaseAiDecision();
    await flushMicrotasks();
    expect(secondEngine.getState().pledgedItems).toHaveLength(1);
    expect(secondEngine.getState().pledgedItems[0]).toMatchObject({
      instanceId: "trophy",
      pledgedByUserId: ai!.id,
      originalOwnerId: "h1",
      originalOwnerName: "alice",
    });
    const pledgedAgain = store.items.get("trophy")!;
    expect(pledgedAgain.status).toBe("pledged");
    expect(pledgedAgain.pledgedRoomId).toBe(room.id);
    expect(systemChatTexts()).toContain(
      "🔥 小美 得意地将夺自 alice 的 ♦︎香槟金圆镜（¥18,000）拍上了牌桌，赢下底池即可原物夺回！",
    );

    await handler.handleMessage("h1", "alice", "poker:action", {
      action: "call",
    });
    await handler.handleMessage("h1", "alice", "poker:action", {
      action: "check",
    });
    await flushMicrotasks();
    expect(secondEngine.getState().phase).toBe("settled");
    const secondSettle = handler["pendingItemSettlementPromises"].get(room.id);
    expect(secondSettle).toBeDefined();
    await secondSettle;
    await flushMicrotasks();

    const reclaimResult = gateway.sent
      .filter((m) => m.type === "poker:hand_result")
      .at(-1)?.payload as {
      itemSettlements?: { action: string; reclaimed?: boolean; toUserId?: string }[];
    };
    expect(reclaimResult.itemSettlements).toEqual([
      expect.objectContaining({
        action: "transfer",
        toUserId: "h1",
        reclaimed: true,
        originalOwnerId: "h1",
      }),
    ]);
    const restored = store.items.get("trophy")!;
    expect(restored.ownerId).toBe("h1");
    expect(restored.originalOwnerId).toBeNull();
    expect(restored.equipped).toBe(false);
    expect(restored.status).toBe("owned");
    expect(restored.pledgedRoomId).toBeNull();
    expect(systemChatTexts()).toContain(
      "🏆 alice 复仇成功！从 小美 手中原物夺回了 ♦︎香槟金圆镜！",
    );
    expect(latestRoomStateFor(ai!.id)?.equippedItems).toEqual(costume);

    // AI profiling keeps structured actions only, and the pledge layer never
    // adds an extra LLM decision call.
    const records = profileStore.getRecentRecords(room.id, ai!.id);
    expect(records).toHaveLength(2);
    const allowed = new Set([
      "fold",
      "check",
      "call",
      "raise",
      "allin",
      "blind",
    ]);
    for (const record of records) {
      for (const action of record.actions) {
        expect(allowed.has(action.action)).toBe(true);
      }
    }
    expect(vi.mocked(decideAiAction)).toHaveBeenCalledTimes(4);
  });

  it("voidHandToSeats excludes pledgedValue from chips and triggers pledged item recovery", async () => {
    seedItem("i2", "eyewear_designer", "h1", 6_000);
    const engine = setupHeadsUp();
    await handler.handleMessage("h1", "alice", "poker:action", {
      action: "pledge",
      itemInstanceIds: ["i2"],
    });
    const state = engine.getState();
    const p1 = state.players.find((p) => p.userId === "h1")!;
    expect(p1.pledgedValue).toBe(6_000);
    expect(p1.totalBet).toBe(7_000);
    expect(p1.chips).toBe(99_000);
    expect(store.items.get("i2")!.status).toBe("pledged");

    handler["voidHandToSeats"](room, engine);

    const seat1 = room.findSeatByUserId("h1")!;
    const seat2 = room.findSeatByUserId("h2")!;
    // 99,000 + (7,000 - 6,000 pledged) = 100,000, NOT 106,000.
    expect(seat1.chips).toBe(100_000);
    expect(seat2.chips).toBe(100_000);

    await vi.waitFor(() => {
      const row = store.items.get("i2")!;
      expect(row.status).toBe("owned");
      expect(row.pledgedRoomId).toBeNull();
      expect(row.pledgedHandId).toBeNull();
    });
  });
});
