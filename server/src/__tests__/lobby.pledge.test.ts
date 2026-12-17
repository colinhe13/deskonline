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
    findUnique: vi.fn(async (args: { where: { id: string } }) => {
      const row = store.users.get(args.where.id);
      return row ? { ...row } : null;
    }),
    findMany: vi.fn(async (args: { where?: { id?: { in: string[] } } }) => {
      const ids = args?.where?.id?.in;
      return [...store.users.values()]
        .filter((row) => !ids || ids.includes(row.id))
        .map((row) => ({ ...row }));
    }),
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
    seedUser("h1");
    seedUser("h2");
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    handler["engines"].clear();
    resetRoom(room);
    clearEconomyCacheForTests();
  });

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
