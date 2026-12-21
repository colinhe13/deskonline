import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  afterAll,
} from "vitest";

vi.mock("../db/client.js", () => ({
  prisma: {
    pokerHand: { upsert: vi.fn().mockResolvedValue({}) },
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    aiPersona: {
      upsert: vi.fn(),
    },
    userItem: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    dailyBailout: {
      count: vi.fn().mockResolvedValue(0),
    },
  },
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
  getPoints: vi.fn().mockResolvedValue(2000000),
  createBuyInHold: vi.fn().mockResolvedValue(undefined),
  activateBuyInHold: vi.fn().mockResolvedValue(true),
  refundBuyInHold: vi.fn().mockResolvedValue(true),
  settleBuyInHold: vi.fn().mockResolvedValue(true),
  updateBuyInHoldAmount: vi.fn().mockResolvedValue(true),
  recoverUnsettledBuyInHolds: vi.fn().mockResolvedValue(0),
}));

vi.mock("../ai/llm.client.js", () => ({
  callLlm: vi.fn().mockResolvedValue({ action: "fold" }),
}));

// Wraps the real decideAiAction so tests can simulate a hung decision.
vi.mock("../ai/decision.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../ai/decision.js")>();
  return { ...actual, decideAiAction: vi.fn(actual.decideAiAction) };
});

vi.mock("../voice/livekit.service.js", () => ({
  livekitService: {
    getRoomName: () => "room",
    generateToken: async () => "token",
    getClientUrl: () => "ws://localhost:7880",
  },
}));

// Deterministic dealing: identity shuffle + an optional rigged deck order.
const deckRig = vi.hoisted(() => ({ cards: null as unknown[] | null }));
vi.mock("../poker/deck.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../poker/deck.js")>();
  return {
    ...actual,
    createDeck: (): Card[] =>
      deckRig.cards ? ([...deckRig.cards] as Card[]) : actual.createDeck(),
    shuffle: (deck: Card[]) => deck,
  };
});

import { prisma } from "../db/client.js";
import {
  deductPoints,
  addPoints,
  settleBuyInHold,
} from "../points/points.service.js";
import { callLlm } from "../ai/llm.client.js";
import { decideAiAction } from "../ai/decision.js";
import { ensureAiAccounts, resetAiStateForTests } from "../ai/accounts.js";
import { config } from "../config.js";
import { profileStore } from "../ai/profiling/store.js";
import { LobbyHandler, SETTLEMENT_WINDOW_MS } from "../lobby/lobby.handler.js";
import { roomManager } from "../lobby/room.manager.js";
import { Room } from "../lobby/room.js";
import { PokerEngine } from "../poker/engine.js";
import type { Card } from "../poker/types.js";
import type { HandRecord } from "../ai/profiling/types.js";

const ORIGINAL_AI_ACCOUNTS = config.aiAccounts;
const ORIGINAL_SUMMARY_WINDOW = config.aiProfileSummaryWindow;
const ORIGINAL_MIN_HANDS = config.aiProfileMinHands;
const ORIGINAL_SUMMARY_EVERY = config.aiProfileSummaryEvery;
const TEST_AI_ACCOUNTS = [
  "AI_XiaoZhi",
  "AI_LaoWang",
  "AI_XiaoMei",
  "AI_AQiang",
];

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

const card = (rank: string, suit: string): Card => ({ rank, suit }) as Card;

function profileRecord(handNumber: number): HandRecord {
  return {
    actions: [
      { street: "preflop", userId: "h1", action: "call", amount: handNumber },
    ],
    winners: [{ userId: "h1", amount: 4 }],
    showdownParticipantIds: [],
    revealedHandNames: {},
    handNumber,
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

describe("lobby AI lifecycle", () => {
  let gateway: ReturnType<typeof makeFakeGateway>;
  let handler: LobbyHandler;
  let room: Room;

  beforeEach(async () => {
    vi.clearAllMocks();
    config.aiAccounts = TEST_AI_ACCOUNTS.join(",");
    config.aiProfileSummaryWindow = 10;
    config.aiProfileMinHands = 5;
    config.aiProfileSummaryEvery = 10;
    vi.mocked(prisma.aiPersona.upsert).mockImplementation(
      async (args: { create: Record<string, unknown> }) =>
        ({ id: `persona-${args.create.slug}`, ...args.create }) as never,
    );
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.user.create).mockImplementation(
      async (args: { data: { username: string } }) =>
        ({
          id: `ai-${args.data.username}`,
          username: args.data.username,
          password: "x",
          points: 10000,
          isAi: true,
          createdAt: new Date(),
        }) as never,
    );

    resetAiStateForTests();
    await ensureAiAccounts();

    gateway = makeFakeGateway();
    handler = new LobbyHandler(gateway as never);
    room = roomManager.getRoom("main")!;
    room.settings = {
      maxPlayers: 9,
      smallBlind: 1,
      bigBlind: 2,
      minBuyIn: 150,
      maxBuyIn: 750,
    };
    resetRoom(room);
    profileStore.clearRoom(room.id);
    deckRig.cards = null;
    handler["engines"].clear();
    handler["aiPending"].clear();
    handler["engineGeneration"].clear();
    handler["roomCommandQueues"].clear();
    handler["disconnectedActionRooms"].clear();
    handler["seatDisconnectVersions"].clear();
    handler["pendingDisconnectDeadlines"].clear();
    handler["seatDisconnectTimers"].forEach((timer) => clearTimeout(timer));
    handler["seatDisconnectTimers"].clear();
    handler["pendingDisconnectTimers"].forEach((timer) => clearTimeout(timer));
    handler["pendingDisconnectTimers"].clear();
  });

  afterEach(() => {
    handler["seatDisconnectTimers"].forEach((timer) => clearTimeout(timer));
    handler["pendingDisconnectTimers"].forEach((timer) => clearTimeout(timer));
    handler["engines"].clear();
    profileStore.clearRoom(room.id);
    deckRig.cards = null;
    resetRoom(room);
  });

  async function joinAndConfirm(userId: string, username: string) {
    await handler.handleMessage(userId, username, "room:join", {
      roomId: "main",
    });
    await handler.handleMessage(userId, username, "room:confirm", {
      buyIn: room.settings.minBuyIn,
    });
  }

  async function addAiAs(hostId: string, requestedUsername?: string) {
    const username =
      requestedUsername ??
      TEST_AI_ACCOUNTS.find(
        (candidate) =>
          !room.seats.some((seat) => seat.userId === `ai-${candidate}`),
      ) ??
      TEST_AI_ACCOUNTS[0];
    await handler.handleMessage(hostId, "host", "ai:add", {
      aiUsername: username,
    });
  }

  // ----------------------------------------------------------------
  // ai:add / ai:remove
  // ----------------------------------------------------------------

  describe("ai:add", () => {
    it("places the whole batch across from the human without moving them", async () => {
      await joinAndConfirm("h1", "alice");
      await handler.handleMessage("h1", "host", "ai:add", { count: 4 });
      expect(room.findSeatByUserId("h1")?.index).toBe(0);
      expect(room.aiSeats().map(s => s.index)).toEqual([3, 4, 5, 6]);
    });

    it("draws distinct AI across batches, skips reservations and publishes four looks", async () => {
      await joinAndConfirm("h1", "alice");
      room.addPendingSeatReservation(
        "h2",
        "bob",
        1,
        room.settings.minBuyIn,
        "hold",
      );
      await handler.handleMessage("h1", "host", "ai:add", { count: 2 });
      expect(room.aiSeats()).toHaveLength(2);
      expect(room.seats[1].userId).toBeNull();
      await handler.handleMessage("h1", "host", "ai:add", { count: 3 });
      expect(room.aiSeats()).toHaveLength(2);
      await handler.handleMessage("h1", "host", "ai:add", { count: 2 });
      expect(new Set(room.aiSeats().map((seat) => seat.userId)).size).toBe(4);
      expect(
        room
          .aiSeats()
          .every(
            (seat) => seat.confirmed && seat.chips === room.settings.minBuyIn,
          ),
      ).toBe(true);
      const state = gateway.sent
        .filter((m) => m.type === "room:state")
        .slice(-1)[0].payload as {
        room: {
          seats: {
            isAi: boolean;
            username: string;
            avatar: unknown;
            equippedItems: { itemId: string }[];
          }[];
        };
      };
      const bots = state.room.seats.filter((s) => s.isAi);
      expect(new Set(bots.map((s) => JSON.stringify(s.avatar))).size).toBe(4);
      expect(
        Object.fromEntries(
          bots.map((s) => [s.username, s.equippedItems.map((i) => i.itemId)]),
        ),
      ).toEqual({
        小美: ["earring_ruby", "wrist_pearl"],
        老王: ["hat_fedora", "outerwear_leather"],
        小智: ["eyewear_gold", "earring_pearl"],
        阿强: ["hat_cap", "eyewear_aviator"],
      });
    });

    it("rejects invalid counts and rolls back the entire batch on failed buy-in", async () => {
      await joinAndConfirm("h1", "alice");
      vi.mocked(deductPoints).mockClear();
      for (const count of [0, -1, 1.5, "2", 5]) {
        await handler.handleMessage("h1", "host", "ai:add", { count });
      }
      expect(deductPoints).not.toHaveBeenCalled();
      vi.mocked(deductPoints).mockRejectedValueOnce(
        new Error("INSUFFICIENT_POINTS"),
      );
      await handler.handleMessage("h1", "host", "ai:add", { count: 2 });
      expect(deductPoints).toHaveBeenCalledTimes(1);
      expect(room.aiSeats()).toHaveLength(0);
      expect(room.entryOrder).toEqual(["h1"]);
    });

    it("seats a pool AI with confirmed min buy-in and deducts points", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1", "AI_XiaoMei");

      const seat = room.aiSeats()[0];
      expect(seat).toBeDefined();
      expect(seat!.username).toBe("小美");
      expect(seat!.confirmed).toBe(true);
      expect(seat!.chips).toBe(room.settings.minBuyIn);
      expect(deductPoints).toHaveBeenCalledWith(
        seat!.userId,
        room.settings.minBuyIn,
      );
    });

    it("seats the AI at a requested empty seat", async () => {
      await joinAndConfirm("h1", "alice");
      await handler.handleMessage("h1", "host", "ai:add", {
        aiUsername: "AI_XiaoMei",
        seatIndex: 5,
      });

      const seat = room.seats[5];
      expect(seat.username).toBe("小美");
      expect(seat.isAi).toBe(true);
      expect(seat.confirmed).toBe(true);
      expect(room.aiSeats()).toHaveLength(1);
    });

    it("rejects a requested seat that is already occupied", async () => {
      await joinAndConfirm("h1", "alice");
      await joinAndConfirm("h2", "bob");
      const bobSeat = room.findSeatByUserId("h2")!.index;
      await handler.handleMessage("h1", "host", "ai:add", {
        aiUsername: "AI_XiaoMei",
        seatIndex: bobSeat,
      });

      expect(room.aiSeats()).toHaveLength(0);
      expect(
        gateway.sent.some(
          (m) =>
            m.userId === "h1" &&
            m.type === "room:error" &&
            (m.payload as { code: string }).code === "SEAT_TAKEN",
        ),
      ).toBe(true);
    });

    it("rejects an out-of-range requested seat index", async () => {
      await joinAndConfirm("h1", "alice");
      await handler.handleMessage("h1", "host", "ai:add", {
        aiUsername: "AI_XiaoMei",
        seatIndex: room.seats.length + 3,
      });

      expect(room.aiSeats()).toHaveLength(0);
      expect(
        gateway.sent.some(
          (m) =>
            m.type === "room:error" &&
            (m.payload as { code: string }).code === "SEAT_TAKEN",
        ),
      ).toBe(true);
    });

    it("allows any seated player (not only the host) to add an AI", async () => {
      await joinAndConfirm("h1", "alice");
      await joinAndConfirm("h2", "bob");
      await handler.handleMessage("h2", "bob", "ai:add", {
        aiUsername: "AI_XiaoZhi",
      });
      expect(room.aiSeats().map((s) => s.username)).toEqual(["小智"]);
      expect(
        gateway.sent.some(
          (m) =>
            m.userId === "h2" &&
            m.type === "room:error" &&
            (m.payload as { code: string }).code === "NOT_HOST",
        ),
      ).toBe(false);
    });

    it("publishes only active accounts and marks occupied choices", async () => {
      await joinAndConfirm("h1", "alice");
      const before = gateway.sent
        .filter((message) => message.type === "room:state")
        .slice(-1)[0];
      const beforeOptions = (
        before?.payload as {
          aiOptions: { username: string; available: boolean }[];
        }
      ).aiOptions;
      // 按难度星级由易到难排序：小美 1★、老王 2★、小志 3★、阿强 4★。
      expect(beforeOptions.map((option) => option.username)).toEqual([
        "AI_XiaoMei",
        "AI_LaoWang",
        "AI_XiaoZhi",
        "AI_AQiang",
      ]);
      expect(beforeOptions).not.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ username: "AI_MeiLing" }),
          expect.objectContaining({ username: "AI_DaLiu" }),
        ]),
      );

      await addAiAs("h1", "AI_LaoWang");
      const after = gateway.sent
        .filter((message) => message.type === "room:state")
        .slice(-1)[0];
      const afterOptions = (
        after?.payload as {
          aiOptions: { username: string; available: boolean }[];
        }
      ).aiOptions;
      expect(afterOptions).toContainEqual({
        username: "AI_LaoWang",
        difficultyStars: 2,
        available: false,
      });
    });

    it("requires a selected active account and rejects retired or malformed input", async () => {
      await joinAndConfirm("h1", "alice");

      await handler.handleMessage("h1", "host", "ai:add", {});
      expect(room.aiSeats()).toHaveLength(0);
      expect(
        gateway.sent.some(
          (message) =>
            message.type === "room:error" &&
            (message.payload as { code: string }).code === "AI_REQUIRED",
        ),
      ).toBe(true);

      await handler.handleMessage("h1", "host", "ai:add", {
        aiUsername: "AI_MeiLing",
      });
      await handler.handleMessage("h1", "host", "ai:add", {
        aiUsername: { toString: () => "AI_XiaoZhi" },
      });
      expect(room.aiSeats()).toHaveLength(0);
      expect(
        gateway.sent.some(
          (message) =>
            message.type === "room:error" &&
            (message.payload as { code: string }).code === "AI_NOT_AVAILABLE",
        ),
      ).toBe(true);
    });

    it("does not add or charge an already seated selected account", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1", "AI_XiaoZhi");
      vi.mocked(deductPoints).mockClear();
      await addAiAs("h1", "AI_XiaoZhi");

      expect(room.aiSeats()).toHaveLength(1);
      expect(deductPoints).not.toHaveBeenCalled();
      expect(
        gateway.sent.some(
          (message) =>
            message.type === "room:error" &&
            (message.payload as { code: string }).code === "AI_ALREADY_SEATED",
        ),
      ).toBe(true);
    });

    it("serializes concurrent requests for the same selected account", async () => {
      await joinAndConfirm("h1", "alice");
      vi.mocked(deductPoints).mockClear();

      await Promise.all([
        handler.handleMessage("h1", "host", "ai:add", {
          aiUsername: "AI_AQiang",
        }),
        handler.handleMessage("h1", "host", "ai:add", {
          aiUsername: "AI_AQiang",
        }),
      ]);

      expect(room.aiSeats()).toHaveLength(1);
      expect(room.aiSeats()[0]?.username).toBe("阿强");
      expect(deductPoints).toHaveBeenCalledTimes(1);
    });

    it("rejects when the room is full", async () => {
      room.settings.maxPlayers = 2;
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      gateway.sent.length = 0;
      await addAiAs("h1");
      expect(room.aiSeats()).toHaveLength(1);
      expect(
        gateway.sent.some(
          (m) =>
            m.type === "room:error" &&
            (m.payload as { code: string }).code === "ROOM_FULL",
        ),
      ).toBe(true);
      room.settings.maxPlayers = 9;
    });

    it("has no per-room AI cap: fills seats with AI until only the table capacity limits it", async () => {
      await joinAndConfirm("h1", "alice");
      for (const username of TEST_AI_ACCOUNTS) {
        await addAiAs("h1", username);
      }

      expect(room.aiSeats()).toHaveLength(4);
      expect(
        room
          .aiSeats()
          .map((s) => s.username)
          .sort(),
      ).toEqual(["小美", "小智", "老王", "阿强"].sort());
      expect(
        gateway.sent.some(
          (m) =>
            m.type === "room:error" &&
            (m.payload as { code: string }).code === "AI_LIMIT_REACHED",
        ),
      ).toBe(false);
    });

    it("frees a slot when an AI is removed, allowing a new one", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      await addAiAs("h1");
      expect(room.aiSeats()).toHaveLength(2);

      const removedId = room.aiSeats()[0]!.userId!;
      await handler.handleMessage("h1", "host", "ai:remove", {
        targetUserId: removedId,
      });
      expect(room.aiSeats()).toHaveLength(1);

      await addAiAs("h1");
      expect(room.aiSeats()).toHaveLength(2);
    });

    it("rolls the seat back when the AI account cannot pay", async () => {
      await joinAndConfirm("h1", "alice");
      vi.mocked(deductPoints).mockRejectedValueOnce(
        new Error("INSUFFICIENT_POINTS"),
      );
      await addAiAs("h1");
      expect(room.aiSeats()).toHaveLength(0);
      expect(
        gateway.sent.some(
          (m) =>
            m.type === "room:error" &&
            (m.payload as { code: string }).code === "AI_INSUFFICIENT_POINTS",
        ),
      ).toBe(true);
    });

    it("resumes a paused game once the AI confirms", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      room.status = "playing";
      handler["startEngine"](room);
      // Human busts → pause
      room.findSeatByUserId("h1")!.chips = 0;
      room.findSeatByUserId("h1")!.confirmed = false;
      room.status = "waiting";
      room.autoResume = true;

      await handler.handleMessage("h1", "alice", "room:confirm", {
        buyIn: room.settings.minBuyIn,
      });
      expect(room.status).toBe("playing");
      expect(room.autoResume).toBe(false);
      expect(handler["engines"].has(room.id)).toBe(true);
    });
  });

  describe("AI 添加不设资产门槛", () => {
    function mockHostAssets(points: number) {
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: "h1",
        username: "alice",
        password: "x",
        points,
        sessionVersion: 0,
        isAi: false,
        personaId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);
    }

    it("advertises all pool AI without lock state or thresholds", async () => {
      mockHostAssets(0);
      await joinAndConfirm("h1", "alice");

      const stateMsg = gateway.sent
        .filter((m) => m.type === "room:state")
        .slice(-1)[0];
      const options = (
        stateMsg!.payload as {
          aiOptions: Record<string, unknown>[];
        }
      ).aiOptions;

      expect(options.map((o) => o.username)).toEqual([
        "AI_XiaoMei",
        "AI_LaoWang",
        "AI_XiaoZhi",
        "AI_AQiang",
      ]);
      expect(options.map((o) => o.difficultyStars)).toEqual([1, 2, 3, 4]);
      for (const option of options) {
        expect(option).not.toHaveProperty("unlocked");
        expect(option).not.toHaveProperty("minTotalAssets");
        // 选择器不接收类型描述（紧凶/松凶等），仅按星级表达难度。
        expect(option).not.toHaveProperty("displayName");
        expect(option).not.toHaveProperty("styleLabel");
      }
    });

    it("lets a low-asset player add the previously locked high-tier AI", async () => {
      mockHostAssets(0);
      await joinAndConfirm("h1", "alice");

      await addAiAs("h1", "AI_AQiang");
      expect(room.aiSeats().map((s) => s.username)).toEqual(["阿强"]);
      expect(
        gateway.sent.some(
          (m) =>
            m.type === "room:error" &&
            (m.payload as { code: string }).code === "AI_LOCKED",
        ),
      ).toBe(false);
    });
  });

  describe("profile summary cadence", () => {
    it("waits for 10 observed hands and sends a 10-hand window", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      vi.mocked(callLlm).mockReset();
      vi.mocked(callLlm).mockResolvedValue({ summary: "风格稳定" });

      for (let hand = 1; hand <= 9; hand++) {
        profileStore.recordHand(room.id, "h1", "alice", profileRecord(hand));
      }
      await handler["runProfileSummaries"](room);
      expect(callLlm).not.toHaveBeenCalled();

      profileStore.recordHand(room.id, "h1", "alice", profileRecord(10));
      await handler["runProfileSummaries"](room);
      expect(callLlm).toHaveBeenCalledTimes(1);
      expect(callLlm.mock.calls[0][1]).toContain('"recentHands"');
      expect(callLlm.mock.calls[0][1]).toContain("hand10");

      vi.mocked(callLlm).mockClear();
      for (let hand = 11; hand <= 19; hand++) {
        profileStore.recordHand(room.id, "h1", "alice", profileRecord(hand));
      }
      await handler["runProfileSummaries"](room);
      expect(callLlm).not.toHaveBeenCalled();

      profileStore.recordHand(room.id, "h1", "alice", profileRecord(20));
      expect(
        profileStore
          .getRecentRecords(room.id, "h1")
          .map((record) => record.handNumber),
      ).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
      await handler["runProfileSummaries"](room);
      expect(callLlm).toHaveBeenCalledTimes(1);
      expect(callLlm.mock.calls[0][1]).toContain("call20");
    });
  });

  describe("ai:remove", () => {
    it("allows any seated player (not only the host) to remove an AI", async () => {
      await joinAndConfirm("h1", "alice");
      await joinAndConfirm("h2", "bob");
      await addAiAs("h1");
      const aiId = room.aiSeats()[0]!.userId!;

      await handler.handleMessage("h2", "bob", "ai:remove", {
        targetUserId: aiId,
      });

      expect(room.aiSeats()).toHaveLength(0);
      expect(
        gateway.sent.some(
          (m) =>
            m.userId === "h2" &&
            m.type === "room:error" &&
            (m.payload as { code: string }).code === "NOT_HOST",
        ),
      ).toBe(false);
    });

    it("removes immediately during waiting and refunds chips", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      const aiId = room.aiSeats()[0]!.userId!;
      vi.mocked(addPoints).mockClear();

      await handler.handleMessage("h1", "host", "ai:remove", {
        targetUserId: aiId,
      });
      expect(room.aiSeats()).toHaveLength(0);
      expect(addPoints).toHaveBeenCalledWith(aiId, room.settings.minBuyIn);
    });

    it("defers removal to the hand boundary during a game", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      room.status = "playing";
      handler["startEngine"](room);
      const ai = room.aiSeats()[0]!;

      const aiId = ai.userId!;
      await handler.handleMessage("h1", "host", "ai:remove", {
        targetUserId: aiId,
      });
      expect(room.findSeatByUserId(aiId)).toBeDefined();
      expect(room.pendingLeaveUserIds).toContain(aiId);
      const detailSeat = room.toDetail().seats.find((s) => s.userId === aiId)!;
      expect(detailSeat.pendingLeave).toBe(true);

      await handler["handleHandEnd"](
        room,
        handler["engineGeneration"].get(room.id)!,
      );

      expect(room.aiSeats()).toHaveLength(0);
      expect(addPoints).toHaveBeenCalledWith(aiId, room.settings.minBuyIn);
    });
  });

  describe("manual leave during a hand", () => {
    async function startPlayingWithHumans() {
      await joinAndConfirm("h1", "alice");
      await joinAndConfirm("h2", "bob");
      await joinAndConfirm("h3", "carol");
      room.status = "playing";
      handler["startEngine"](room);
    }

    it("folds the leaver and keeps the same engine for the remaining players", async () => {
      await startPlayingWithHumans();
      const engine = handler["engines"].get(room.id)!;
      const handNumber = engine.getState().handNumber;

      await handler.handleMessage("h2", "bob", "room:leave", {});

      expect(handler["engines"].get(room.id)).toBe(engine);
      expect(engine.getState().handNumber).toBe(handNumber);
      expect(
        engine.getState().players.find((p) => p.userId === "h2")?.folded,
      ).toBe(true);
      expect(room.pendingLeaveUserIds).toContain("h2");
      expect(room.findSeatByUserId("h2")?.connected).toBe(false);
      expect(room.status).toBe("playing");

      await handler.handleMessage("h2", "bob", "room:leave", {});
      expect(room.pendingLeaveUserIds).toEqual(["h2"]);
      expect(
        engine.getState().actionLog.filter((entry) => entry === "bob fold"),
      ).toHaveLength(1);
    });

    it("removes the leaver and refunds only the remaining stack at the hand boundary", async () => {
      await startPlayingWithHumans();
      const engine = handler["engines"].get(room.id)!;
      await handler.handleMessage("h1", "alice", "room:leave", {});

      let guard = 0;
      while (engine.getState().phase !== "settled" && guard++ < 100) {
        const state = engine.getState();
        const current = state.players[state.currentPlayerIndex]!;
        const actions = engine.getAvailableActionsForPlayer(current.userId);
        const check = actions.find((action) => action.type === "check");
        const call = actions.find((action) => action.type === "call");
        expect(
          engine.handleAction(
            current.userId,
            check ? "check" : "call",
            call?.amount,
          ),
        ).toBe(true);
      }
      expect(engine.getState().phase).toBe("settled");

      const remainingStack = engine
        .getState()
        .players.find((player) => player.userId === "h1")!.chips;
      vi.mocked(addPoints).mockClear();
      await handler["handleHandEnd"](
        room,
        handler["engineGeneration"].get(room.id)!,
      );

      expect(room.findSeatByUserId("h1")).toBeUndefined();
      expect(room.pendingLeaveUserIds).toEqual([]);
      expect(addPoints).toHaveBeenCalledWith("h1", remainingStack);
      expect(handler["engines"].get(room.id)).not.toBe(engine);
      expect(
        handler["engines"]
          .get(room.id)!
          .getState()
          .players.map((p) => p.userId),
      ).not.toContain("h1");
    });

    it("settles a manual leaver's active hold exactly once", async () => {
      await startPlayingWithHumans();
      const engine = handler["engines"].get(room.id)!;
      const seat = room.findSeatByUserId("h2")!;
      const player = engine.getState().players.find((p) => p.userId === "h2")!;
      seat.buyInHoldOperationId = "hold-h2";

      await handler.handleMessage("h2", "bob", "room:leave", {});

      let guard = 0;
      while (engine.getState().phase !== "settled" && guard++ < 100) {
        const state = engine.getState();
        const current = state.players[state.currentPlayerIndex]!;
        const actions = engine.getAvailableActionsForPlayer(current.userId);
        const check = actions.find((action) => action.type === "check");
        const call = actions.find((action) => action.type === "call");
        expect(
          engine.handleAction(
            current.userId,
            check ? "check" : "call",
            call?.amount,
          ),
        ).toBe(true);
      }
      expect(engine.getState().phase).toBe("settled");

      vi.mocked(settleBuyInHold).mockClear();
      vi.mocked(addPoints).mockClear();
      await handler["handleHandEnd"](
        room,
        handler["engineGeneration"].get(room.id)!,
      );

      expect(settleBuyInHold).toHaveBeenCalledTimes(1);
      expect(settleBuyInHold).toHaveBeenCalledWith("hold-h2", player.chips);
      expect(addPoints).not.toHaveBeenCalledWith("h2", expect.anything());
      expect(room.findSeatByUserId("h2")).toBeUndefined();
    });

    it("defers a leave received in the settlement window to the single hand boundary", async () => {
      await startPlayingWithHumans();
      const engine = handler["engines"].get(room.id)!;
      engine.getState().phase = "settled";

      await handler.handleMessage("h2", "bob", "room:leave", {});
      expect(handler["engines"].get(room.id)).toBe(engine);
      expect(room.pendingLeaveUserIds).toEqual(["h2"]);

      const oldGeneration = handler["engineGeneration"].get(room.id)!;
      await handler["handleHandEnd"](room, oldGeneration);
      const nextEngine = handler["engines"].get(room.id)!;
      expect(nextEngine).not.toBe(engine);
      expect(
        nextEngine.getState().players.map((player) => player.userId),
      ).not.toContain("h2");

      await handler["handleHandEnd"](room, oldGeneration);
      expect(handler["engines"].get(room.id)).toBe(nextEngine);
    });

    it("does not pause the remaining humans when the leaver has zero chips", async () => {
      await startPlayingWithHumans();
      const engine = handler["engines"].get(room.id)!;
      const seat = room.findSeatByUserId("h2")!;
      seat.chips = 0;
      seat.confirmed = false;
      room.autoResume = true;
      engine.getState().phase = "settled";

      await handler.handleMessage("h2", "bob", "room:leave", {});
      await handler["handleHandEnd"](
        room,
        handler["engineGeneration"].get(room.id)!,
      );

      expect(room.status).toBe("playing");
      expect(room.autoResume).toBe(false);
      expect(room.findSeatByUserId("h2")).toBeUndefined();
    });
  });

  // ----------------------------------------------------------------
  // Hand boundary: AI rebuy / pure-AI dissolve / rebuild
  // ----------------------------------------------------------------

  describe("hand boundary", () => {
    async function startPlayingWithAi() {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      room.status = "playing";
      handler["startEngine"](room);
      return room.aiSeats()[0]!;
    }

    it("auto-rebuys busted AI seats and keeps the game running", async () => {
      const ai = await startPlayingWithAi();
      room.findSeatByUserId(ai.userId!)!.chips = 0; // busted this hand

      await handler["handleHandEnd"](
        room,
        handler["engineGeneration"].get(room.id)!,
      );

      expect(deductPoints).toHaveBeenCalledWith(
        ai.userId,
        room.settings.minBuyIn,
      );
      const seat = room.findSeatByUserId(ai.userId!)!;
      expect(seat.confirmed).toBe(true);
      // The rebuilt hand may already have posted a blind or completed an AI
      // action before this assertion runs; the rebuy invariant is confirmed
      // status plus a positive stack.
      expect(seat.chips).toBeGreaterThan(0);
      expect(room.status).toBe("playing");
      expect(room.autoResume).toBe(false);
      const engine = handler["engines"].get(room.id)!;
      expect(engine.getState().players.map((p) => p.userId)).toContain(
        ai.userId,
      );
    });

    it("removes the AI without minting chips when rebuy fails", async () => {
      const ai = await startPlayingWithAi();
      const aiId = ai.userId!;
      room.findSeatByUserId(aiId)!.chips = 0;
      vi.mocked(deductPoints).mockRejectedValueOnce(
        new Error("INSUFFICIENT_POINTS"),
      );
      vi.mocked(addPoints).mockClear();

      await handler["handleHandEnd"](
        room,
        handler["engineGeneration"].get(room.id)!,
      );

      expect(room.findSeatByUserId(aiId)).toBeUndefined();
      // busted chips were 0 → nothing may be credited back
      expect(addPoints).not.toHaveBeenCalledWith(aiId, expect.anything());
      // single human left → back to waiting, no engine
      expect(room.status).toBe("waiting");
      expect(handler["engines"].has(room.id)).toBe(false);
    });

    it("seats an AI added mid-hand at the next rebuild", async () => {
      await joinAndConfirm("h1", "alice");
      await joinAndConfirm("h2", "bob");
      room.status = "playing";
      handler["startEngine"](room);

      await addAiAs("h1");
      const ai = room.aiSeats()[0]!;
      let engine = handler["engines"].get(room.id)!;
      expect(engine.getState().players.map((p) => p.userId)).not.toContain(
        ai.userId,
      );

      await handler["handleHandEnd"](
        room,
        handler["engineGeneration"].get(room.id)!,
      );

      engine = handler["engines"].get(room.id)!;
      expect(engine.getState().players.map((p) => p.userId)).toContain(
        ai.userId,
      );
      // The AI posts a blind in the rebuilt hand (it is in the roster).
      const aiPlayer = engine
        .getState()
        .players.find((p) => p.userId === ai.userId)!;
      expect(aiPlayer.totalBet).toBeGreaterThanOrEqual(0);
    });

    it("dissolves a pure-AI table immediately when the last human leaves mid-hand", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      room.status = "playing";
      handler["startEngine"](room);
      const aiId = room.aiSeats()[0]!.userId!;
      vi.mocked(addPoints).mockClear();

      await handler.handleMessage("h1", "alice", "room:leave", {});

      // Teardown is immediate — no AI-vs-AI continuation, no waiting for
      // the hand to finish.
      expect(room.playerCount).toBe(0);
      expect(room.aiSeats()).toHaveLength(0);
      expect(addPoints).toHaveBeenCalledWith(aiId, expect.any(Number));
      expect(room.status).toBe("waiting");
      expect(handler["engines"].has(room.id)).toBe(false);
    });

    it("voids the in-progress hand and refunds every in-hand bet on last-human leave", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      room.status = "playing";
      handler["startEngine"](room);
      const engine = handler["engines"].get(room.id)!;
      const aiId = room.aiSeats()[0]!.userId!;
      const buyIn = room.settings.minBuyIn;

      // Keep the hand alive: AI calls the preflop raise, then checks the
      // flop, handing the action back to h1.
      vi.mocked(callLlm)
        .mockResolvedValueOnce({ action: "call" })
        .mockResolvedValueOnce({ action: "check" });
      engine.handleAction("h1", "raise", 4);
      await vi.waitFor(() => {
        const state = engine.getState();
        expect(state.phase).toBe("flop");
        expect(state.currentPlayerIndex).toBe(0);
      });
      const h1Bet = engine
        .getState()
        .players.find((p) => p.userId === "h1")!.totalBet;
      expect(h1Bet).toBeGreaterThan(0);
      vi.mocked(addPoints).mockClear();
      vi.mocked(deductPoints).mockClear();

      await handler.handleMessage("h1", "alice", "room:leave", {});

      expect(handler["engines"].has(room.id)).toBe(false);
      expect(room.status).toBe("waiting");
      expect(room.playerCount).toBe(0);
      // Full refund: the voided hand returns h1's buy-in incl. the live bet,
      // and the AI's full stack is refunded — nothing minted, nothing lost.
      expect(addPoints).toHaveBeenCalledWith("h1", buyIn);
      expect(addPoints).toHaveBeenCalledWith(aiId, buyIn);
      expect(deductPoints).not.toHaveBeenCalled();
    });

    it("still plays the hand out when another human remains seated", async () => {
      await joinAndConfirm("h1", "alice");
      await joinAndConfirm("h2", "bob");
      room.status = "playing";
      handler["startEngine"](room);
      const engine = handler["engines"].get(room.id)!;

      await handler.handleMessage("h2", "bob", "room:leave", {});

      // h2 folded (heads-up, so the hand settles naturally — it is NOT voided)
      // and h2 is queued for removal at the hand boundary.
      expect(room.pendingLeaveUserIds).toContain("h2");
      expect(handler["engines"].has(room.id)).toBe(true);
      await vi.waitFor(() => {
        expect(engine.getState().phase).toBe("settled");
      });
      // The winner keeps the pot: no refund for either seat.
      expect(room.findSeatByUserId("h1")!.chips).toBe(
        room.settings.minBuyIn + room.settings.bigBlind,
      );
      expect(room.findSeatByUserId("h2")!.chips).toBe(
        room.settings.minBuyIn - room.settings.bigBlind,
      );
      vi.mocked(addPoints).mockClear();

      await handler["handleHandEnd"](
        room,
        handler["engineGeneration"].get(room.id)!,
      );

      expect(room.findSeatByUserId("h2")).toBeUndefined();
      expect(room.findSeatByUserId("h1")).toBeDefined();
      // h2 is refunded exactly the settled stack — points stay balanced.
      expect(addPoints).toHaveBeenCalledWith(
        "h2",
        room.settings.minBuyIn - room.settings.bigBlind,
      );
    });
  });

  // ----------------------------------------------------------------
  // Adversarial regressions (lock coverage + eject failure recovery)
  // ----------------------------------------------------------------

  describe("adversarial regressions", () => {
    it("recovers to a fresh hand when eject settlement fails after teardown", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      room.status = "playing";
      handler["startEngine"](room);
      const aiId = room.aiSeats()[0]!.userId!;
      // AI is queued for hand-boundary removal and carries a poisoned hold.
      room.queuePendingLeave(aiId);
      room.findSeatByUserId(aiId)!.buyInHoldOperationId = "hold-poison";
      vi.mocked(settleBuyInHold).mockImplementation(
        async (operationId: string) => operationId !== "hold-poison",
      );

      // Last human leaves → void → destroyEngine → settleSeatChanges throws.
      await expect(
        handler.handleMessage("h1", "alice", "room:leave", {}),
      ).rejects.toThrow("HOLD_SETTLEMENT_FAILED");

      // Recovery: engine destroyed mid-flow must not strand the room in
      // "playing" with no engine. Only an AI seat remains (confirmedCount
      // 1), so the room degrades to waiting + autoResume instead.
      expect(handler["engines"].has(room.id)).toBe(false);
      expect(room.status).toBe("waiting");
      expect(room.autoResume).toBe(true);
      expect(room.findSeatByUserId("h1")).toBeUndefined();
    });

    it("keeps the live engine untouched when eject fails before teardown", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      room.status = "playing";
      handler["startEngine"](room);
      // Poison the leaver's own hold so eject aborts before destroyEngine.
      room.findSeatByUserId("h1")!.buyInHoldOperationId = "hold-poison";
      vi.mocked(settleBuyInHold).mockImplementation(
        async (operationId: string) => operationId !== "hold-poison",
      );

      await expect(
        handler.handleMessage("h1", "alice", "room:leave", {}),
      ).rejects.toThrow("HOLD_SETTLEMENT_FAILED");

      // Engine still alive → recovery is a no-op; the hand plays on and the
      // seat state re-syncs from the engine at settlement.
      expect(handler["engines"].has(room.id)).toBe(true);
      expect(room.status).toBe("playing");
      expect(room.findSeatByUserId("h1")).toBeDefined();
    });

    it("serializes duplicate room:confirm so the buy-in is deducted once", async () => {
      await handler.handleMessage("h1", "alice", "room:join", {
        roomId: "main",
      });
      // Hang the first confirm inside the lock; a pre-lock implementation
      // would let the second call read confirmed===false and double-deduct.
      vi.mocked(deductPoints).mockReturnValueOnce(
        new Promise(() => {}) as never,
      );
      const first = handler.handleMessage("h1", "alice", "room:confirm", {
        buyIn: room.settings.minBuyIn,
      });
      // Not awaited: it must stay queued behind the hung first confirm.
      const second = handler.handleMessage("h1", "alice", "room:confirm", {
        buyIn: room.settings.minBuyIn,
      });
      const firstState = await Promise.race([
        first.then(() => "done"),
        new Promise((resolve) => setTimeout(() => resolve("blocked"), 50)),
      ]);
      const secondState = await Promise.race([
        second.then(() => "done"),
        new Promise((resolve) => setTimeout(() => resolve("blocked"), 50)),
      ]);

      expect(firstState).toBe("blocked");
      expect(secondState).toBe("blocked");
      expect(deductPoints).toHaveBeenCalledTimes(1); // no double deduction
      expect(room.findSeatByUserId("h1")!.confirmed).toBe(false);
      handler["roomCommandQueues"].clear(); // drop the hung chain
    });

    it("serializes room:update-settings against room:start", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      // Hang update-settings inside the lock at its first refund await.
      vi.mocked(addPoints).mockReturnValueOnce(new Promise(() => {}) as never);
      const update = handler.handleMessage(
        "h1",
        "host",
        "room:update-settings",
        { minBuyIn: 200, maxBuyIn: 2000 },
      );
      // Not awaited: it must stay queued behind the hung settings change.
      const start = handler.handleMessage("h1", "alice", "room:start", {});
      const startState = await Promise.race([
        start.then(() => "done"),
        new Promise((resolve) => setTimeout(() => resolve("blocked"), 50)),
      ]);
      const updateState = await Promise.race([
        update.then(() => "done"),
        new Promise((resolve) => setTimeout(() => resolve("blocked"), 50)),
      ]);

      // start must not slip past the in-flight settings change.
      expect(startState).toBe("blocked");
      expect(updateState).toBe("blocked");
      expect(room.status).toBe("waiting");
      expect(handler["engines"].has(room.id)).toBe(false);
      handler["roomCommandQueues"].clear(); // drop the hung chain
    });
  });

  // ----------------------------------------------------------------
  // room:start buy-in gate
  // ----------------------------------------------------------------

  describe("room:start buy-in gate", () => {
    it("rejects start while the host has not confirmed their buy-in", async () => {
      await handler.handleMessage("h1", "alice", "room:join", {
        roomId: "main",
      });
      // Host stays unconfirmed; two AI seats auto-confirm and satisfy the
      // confirmed-count threshold on their own.
      await addAiAs("h1");
      await addAiAs("h1", "AI_LaoWang");
      expect(room.confirmedCount).toBeGreaterThanOrEqual(2);

      await handler.handleMessage("h1", "alice", "room:start", {});

      expect(room.status).toBe("waiting");
      expect(handler["engines"].has(room.id)).toBe(false);
      expect(
        gateway.sent.some(
          (m) =>
            m.userId === "h1" &&
            m.type === "room:error" &&
            (m.payload as { code: string }).code === "BUY_IN_NOT_CONFIRMED",
        ),
      ).toBe(true);
    });

    it("starts once the host confirms; unconfirmed humans sit out", async () => {
      await handler.handleMessage("h1", "alice", "room:join", {
        roomId: "main",
      });
      await handler.handleMessage("h2", "bob", "room:join", {
        roomId: "main",
      });
      await addAiAs("h1");
      // Only the host confirms; h2 stays seated but unconfirmed.
      await handler.handleMessage("h1", "alice", "room:confirm", {
        buyIn: room.settings.minBuyIn,
      });

      await handler.handleMessage("h1", "alice", "room:start", {});

      expect(room.status).toBe("playing");
      const engine = handler["engines"].get(room.id)!;
      const playerIds = engine.getState().players.map((p) => p.userId);
      expect(playerIds).toContain("h1");
      expect(playerIds).not.toContain("h2"); // sits out until they confirm
      expect(room.findSeatByUserId("h2")).toBeDefined();
    });
  });

  // ----------------------------------------------------------------
  // Spectating (观战)
  // ----------------------------------------------------------------

  describe("spectating", () => {
    async function startPlayingWithAi() {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      room.status = "playing";
      handler["startEngine"](room);
    }

    it("join mid-hand enters as spectator with a card-hidden snapshot", async () => {
      await startPlayingWithAi();
      gateway.sent.length = 0;

      await handler.handleMessage("h2", "bob", "room:join", { roomId: "main" });

      expect(room.isSpectator("h2")).toBe(true);
      expect(room.findSeatByUserId("h2")).toBeUndefined();
      expect(
        gateway.sent.some((m) => m.userId === "h2" && m.type === "room:error"),
      ).toBe(false);

      const update = gateway.sent.find(
        (m) => m.userId === "h2" && m.type === "poker:update",
      );
      expect(update).toBeDefined();
      const payload = update!.payload as {
        state: { players: { cards: unknown[] }[] };
        availableActions: unknown[];
      };
      expect(payload.availableActions).toEqual([]);
      for (const p of payload.state.players) expect(p.cards).toEqual([]);

      // Spectators get no voice token.
      expect(
        gateway.sent.some((m) => m.userId === "h2" && m.type === "voice:token"),
      ).toBe(false);
    });

    it("full waiting room enters as spectator without displacing anyone", async () => {
      room.settings.maxPlayers = 2;
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      expect(room.isFull).toBe(true);
      vi.mocked(addPoints).mockClear();

      await handler.handleMessage("h2", "bob", "room:join", { roomId: "main" });

      expect(room.isSpectator("h2")).toBe(true);
      // The AI seat is untouched — no refund, no swap.
      expect(room.aiSeats()).toHaveLength(1);
      expect(addPoints).not.toHaveBeenCalled();
      room.settings.maxPlayers = 9;
    });

    it("engine updates reach spectators with no hole cards", async () => {
      await startPlayingWithAi();
      await handler.handleMessage("h2", "bob", "room:join", { roomId: "main" });
      gateway.sent.length = 0;

      const engine = handler["engines"].get(room.id)!;
      engine.handleAction("h1", "raise", 4);

      const toSpectator = gateway.sent.filter(
        (m) => m.type === "poker:update" && m.userIds?.includes("h2"),
      );
      expect(toSpectator.length).toBeGreaterThan(0);
      for (const m of toSpectator) {
        const payload = m.payload as {
          state: { players: { cards: unknown[] }[] };
          availableActions: unknown[];
        };
        expect(payload.availableActions).toEqual([]);
        for (const p of payload.state.players) expect(p.cards).toEqual([]);
      }
    });

    it("hand results are broadcast to spectators", async () => {
      await startPlayingWithAi();
      await handler.handleMessage("h2", "bob", "room:join", { roomId: "main" });
      gateway.sent.length = 0;

      handler["engines"].get(room.id)!.handleAction("h1", "fold");

      expect(
        gateway.sent.some(
          (m) => m.type === "poker:hand_result" && m.userIds?.includes("h2"),
        ),
      ).toBe(true);
    });

    it("spectator seats themselves once a seat frees up", async () => {
      room.settings.maxPlayers = 2;
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      await handler.handleMessage("h2", "bob", "room:join", { roomId: "main" });
      expect(room.isSpectator("h2")).toBe(true);

      // Still spectating while the room is full.
      await handler.handleMessage("h2", "bob", "room:join", { roomId: "main" });
      expect(room.isSpectator("h2")).toBe(true);

      const aiId = room.aiSeats()[0]!.userId!;
      await handler.handleMessage("h1", "alice", "ai:remove", {
        targetUserId: aiId,
      });

      gateway.sent.length = 0;
      await handler.handleMessage("h2", "bob", "room:join", {
        roomId: "main",
        seatIndex: 1,
      });
      expect(room.isSpectator("h2")).toBe(false);
      const seat = room.findSeatByUserId("h2")!;
      expect(seat.index).toBe(1);
      expect(seat.confirmed).toBe(false); // must confirm the buy-in
      expect(
        gateway.sent.some((m) => m.userId === "h2" && m.type === "voice:token"),
      ).toBe(true);
      room.settings.maxPlayers = 9;
    });

    it("room:leave and disconnect remove spectators immediately", async () => {
      await startPlayingWithAi();
      await handler.handleMessage("h2", "bob", "room:join", { roomId: "main" });
      expect(room.isSpectator("h2")).toBe(true);

      handler.handleDisconnect("h2");
      expect(room.isSpectator("h2")).toBe(false);
      // Players are untouched by spectator cleanup.
      expect(room.playerCount).toBe(2);

      await handler.handleMessage("h2", "bob", "room:join", { roomId: "main" });
      expect(room.isSpectator("h2")).toBe(true);
      await handler.handleMessage("h2", "bob", "room:leave", {});
      expect(room.isSpectator("h2")).toBe(false);
    });

    it("reconnect restores the spectator snapshot without voice", async () => {
      await startPlayingWithAi();
      await handler.handleMessage("h2", "bob", "room:join", { roomId: "main" });
      gateway.sent.length = 0;

      await handler.handleMessage("h2", "bob", "reconnect", {});

      expect(
        gateway.sent.some(
          (m) => m.userId === "h2" && m.type === "poker:update",
        ),
      ).toBe(true);
      expect(
        gateway.sent.some(
          (m) =>
            m.userId === "h2" &&
            m.type === "reconnect:success" &&
            (m.payload as { roomId: string }).roomId === "main",
        ),
      ).toBe(true);
      expect(
        gateway.sent.some((m) => m.userId === "h2" && m.type === "voice:token"),
      ).toBe(false);
    });
  });

  // ----------------------------------------------------------------
  // AI turns + real hand integration
  // ----------------------------------------------------------------

  describe("AI turns", () => {
    it("drives the AI seat server-side so the hand never stalls", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      room.status = "playing";
      handler["startEngine"](room);

      const engine = handler["engines"].get(room.id)!;
      const state = engine.getState();
      // Heads-up style 2-player hand: dealer idx0 (h1) is SB and acts first.
      expect(state.players).toHaveLength(2);
      const current = state.players[state.currentPlayerIndex];
      expect(current.userId).toBe("h1");

      vi.mocked(callLlm).mockReset().mockResolvedValue({ action: "fold" });
      // Human raises; the AI (BB) must respond via the mocked LLM (fold).
      expect(engine.handleAction("h1", "raise", 4)).toBe(true);
      await vi.waitFor(() => {
        expect(engine.getState().phase).toBe("settled");
      });
      expect(callLlm).toHaveBeenCalled();
      const row = vi.mocked(prisma.pokerHand.upsert).mock.calls.at(-1)![0]
        .create;
      expect(row.id).toBe(handler["roomHandIds"].get(room.id));
      expect(row.actions).toMatchObject([
        { source: "blind" },
        { source: "blind" },
        { source: "player", action: "raise" },
        {
          source: "ai",
          action: "fold",
          decision: { source: "llm", selected: "fold", callCost: 3 },
        },
      ]);
      expect(JSON.stringify(gateway.sent)).not.toContain("inputOptions");
    });

    it("commits a BB check before the same AI immediately opens the flop", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      room.status = "playing";
      vi.mocked(callLlm)
        .mockReset()
        .mockResolvedValue({ action: "check", plan: "看翻牌再定" });
      handler["startEngine"](room);
      const engine = handler["engines"].get(room.id)!;
      expect(engine.handleAction("h1", "call")).toBe(true);
      await vi.waitFor(() =>
        expect(vi.mocked(callLlm).mock.calls.length).toBeGreaterThanOrEqual(2),
      );
      const flop = JSON.parse(vi.mocked(callLlm).mock.calls[1][1]);
      expect(flop.phase).toBe("flop");
      expect(flop.myPreviousPlans).toMatchObject([
        { street: "preflop", action: "check", plan: "看翻牌再定" },
      ]);
      expect(
        JSON.stringify(vi.mocked(prisma.pokerHand.upsert).mock.calls),
      ).not.toContain("看翻牌再定");
      handler["destroyEngine"](room);
    });

    it("falls back to check/fold when the LLM is unavailable", async () => {
      vi.mocked(callLlm).mockResolvedValue(null);
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      room.status = "playing";
      handler["startEngine"](room);

      const engine = handler["engines"].get(room.id)!;
      engine.handleAction("h1", "raise", 4);
      await vi.waitFor(() => {
        expect(engine.getState().phase).toBe("settled");
      });
      expect(
        vi.mocked(prisma.pokerHand.upsert).mock.calls.at(-1)![0].create.actions,
      ).toContainEqual(
        expect.objectContaining({
          decision: expect.objectContaining({
            source: "fallback",
            failReason: "no_response",
          }),
        }),
      );
      expect(
        profileStore.getRecentRecords(
          room.id,
          engine.getState().players[1].userId,
        ),
      ).toHaveLength(0);
      expect(profileStore.getRecentRecords(room.id, "h1")).toHaveLength(1);
      // AI had to call the raise (no check) → fallback folded.
      expect(
        engine.getState().players.find((p) => p.isAi)?.folded ?? true,
      ).toBe(true);
    });

    it("watchdog forces a fallback action if the decision hangs forever", async () => {
      const original = vi.mocked(decideAiAction).getMockImplementation();
      vi.useFakeTimers();
      try {
        vi.mocked(decideAiAction).mockReturnValue(
          new Promise(() => {}) as never,
        );
        await joinAndConfirm("h1", "alice");
        await addAiAs("h1");
        room.status = "playing";
        handler["startEngine"](room);

        const engine = handler["engines"].get(room.id)!;
        engine.handleAction("h1", "raise", 4);
        // Watchdog fires at aiTimeoutMs + 5000 even though decide never
        // resolves; the fallback order is check -> fold -> call -> allin, so
        // facing the raise the AI folds and the hand settles.
        await vi.advanceTimersByTimeAsync(16000);
        expect(
          vi
            .mocked(prisma.pokerHand.upsert)
            .mock.calls.some(([row]) =>
              JSON.stringify(row.create.actions).includes(
                '"source":"watchdog"',
              ),
            ),
        ).toBe(true);
        expect(engine.getState().phase).toBe("settled");
        expect(
          engine.getState().actionLog.some((l) => l.includes("fold")),
        ).toBe(true);
      } finally {
        vi.useRealTimers();
        if (original) vi.mocked(decideAiAction).mockImplementation(original);
      }
    });

    it("pauses with autoResume when a human busts, resuming after rebuy", async () => {
      vi.useFakeTimers();
      try {
        await joinAndConfirm("h1", "alice");
        await addAiAs("h1");
        room.status = "playing";

        // Build the engine manually so the deck can be rigged before deal.
        const players = room.confirmedSeats().map((s) => ({
          userId: s.userId!,
          username: s.username!,
          seatIndex: s.index,
          chips: s.chips,
          isAi: s.isAi,
        }));
        const engine = new PokerEngine(
          players,
          room.settings.smallBlind,
          room.settings.bigBlind,
          0,
          (type, payload) =>
            handler["broadcastEngineMessage"](room, type, payload),
        );
        deckRig.cards = [
          // idx0 (h1) hole cards: junk; idx1 (AI) hole cards: aces.
          card("7", "hearts"),
          card("2", "diamonds"),
          card("A", "spades"),
          card("A", "clubs"),
          // board — no straight/flush help; aces stay best
          card("9", "diamonds"),
          card("4", "clubs"),
          card("3", "spades"),
          card("K", "hearts"),
          card("8", "spades"),
        ];
        handler["engines"].set(room.id, engine);
        handler["bumpGeneration"](room.id);
        engine.startHand();
        deckRig.cards = null;

        // Heads-up: dealer idx0 (h1) is SB and acts first. Human shoves;
        // the AI must call off its stack (stack == toCall → allin option).
        vi.mocked(callLlm).mockResolvedValue({ action: "allin", amount: 148 });
        engine.handleAction("h1", "allin", 149);
        await vi.advanceTimersByTimeAsync(0);
        expect(engine.getState().phase).toBe("settled");
        expect(room.findSeatByUserId("h1")!.chips).toBe(0);
        expect(room.autoResume).toBe(true);
        expect(room.findSeatByUserId("h1")!.confirmed).toBe(false);

        // Settlement window elapses → game pauses for the human rebuy.
        await vi.advanceTimersByTimeAsync(SETTLEMENT_WINDOW_MS + 1);
        expect(room.status).toBe("waiting");
        expect(room.autoResume).toBe(true);
        const stateMsg = gateway.sent
          .filter((m) => m.type === "room:state")
          .at(-1);
        expect(
          (stateMsg!.payload as { room: { autoResume: boolean } }).room
            .autoResume,
        ).toBe(true);

        // Human re-buys → auto-resume with the same roster.
        await handler.handleMessage("h1", "alice", "room:confirm", {
          buyIn: room.settings.minBuyIn,
        });
        expect(room.status).toBe("playing");
        expect(room.autoResume).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  // ----------------------------------------------------------------
  // Disconnect management
  // ----------------------------------------------------------------

  describe("disconnect management", () => {
    async function startPlayingWithHumans() {
      await joinAndConfirm("h1", "alice");
      await joinAndConfirm("h2", "bob");
      room.status = "playing";
      handler["startEngine"](room);
      gateway.sent.length = 0;
    }

    it("keeps a disconnected player seated until the 60s deadline", async () => {
      vi.useFakeTimers();
      try {
        await startPlayingWithHumans();
        handler.handleDisconnect("h2");

        expect(room.findSeatByUserId("h2")).toMatchObject({
          connected: false,
          autoManaged: false,
        });

        await vi.advanceTimersByTimeAsync(59_999);
        expect(room.findSeatByUserId("h2")).toMatchObject({
          connected: false,
          autoManaged: false,
        });

        await vi.advanceTimersByTimeAsync(1);
        expect(room.findSeatByUserId("h2")).toMatchObject({
          connected: false,
          autoManaged: true,
        });
        expect(room.isSpectator("h2")).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it("automatically checks without adding chips when check is legal", async () => {
      vi.useFakeTimers();
      try {
        await startPlayingWithHumans();
        const engine = handler["engines"].get(room.id)!;
        const state = engine.getState();
        const current = state.players[state.currentPlayerIndex]!;
        state.currentBet = current.bet;
        const chipsBefore = current.chips;
        const totalBetBefore = current.totalBet;

        handler.handleDisconnect(current.userId);
        await vi.advanceTimersByTimeAsync(0);

        expect(current.chips).toBe(chipsBefore);
        expect(current.totalBet).toBe(totalBetBefore);
        expect(current.folded).toBe(false);
        expect(state.actionLog).toContain(`${current.username} check`);
      } finally {
        vi.useRealTimers();
      }
    });

    it("automatically folds instead of calling when chips are required", async () => {
      vi.useFakeTimers();
      try {
        await startPlayingWithHumans();
        const engine = handler["engines"].get(room.id)!;
        const state = engine.getState();
        const current = state.players[state.currentPlayerIndex]!;
        const totalBetBefore = current.totalBet;

        handler.handleDisconnect(current.userId);
        await vi.advanceTimersByTimeAsync(0);

        expect(current.folded).toBe(true);
        expect(current.totalBet).toBe(totalBetBefore);
        expect(state.actionLog).not.toContain(`${current.username} call 1`);
        expect(state.actionLog.some((entry) => entry.endsWith(" fold"))).toBe(
          true,
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it("cancels the managed state on reconnect and invalidates the timer", async () => {
      vi.useFakeTimers();
      try {
        await startPlayingWithHumans();
        handler.handleDisconnect("h2");
        await vi.advanceTimersByTimeAsync(60_000);
        expect(room.findSeatByUserId("h2")?.autoManaged).toBe(true);

        await handler.handleMessage("h2", "bob", "reconnect", {});
        expect(room.findSeatByUserId("h2")).toMatchObject({
          connected: true,
          autoManaged: false,
        });

        await vi.advanceTimersByTimeAsync(60_000);
        expect(room.findSeatByUserId("h2")).toBeDefined();
        expect(room.isSpectator("h2")).toBe(false);
        expect(
          gateway.sent.some(
            (message) =>
              message.userId === "h2" && message.type === "reconnect:success",
          ),
        ).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it("restarts the 60s window after a short reconnect", async () => {
      vi.useFakeTimers();
      try {
        await startPlayingWithHumans();
        handler.handleDisconnect("h2");
        await vi.advanceTimersByTimeAsync(30_000);
        await handler.handleMessage("h2", "bob", "reconnect", {});

        handler.handleDisconnect("h2");
        await vi.advanceTimersByTimeAsync(30_000);
        expect(room.findSeatByUserId("h2")?.autoManaged).toBe(false);

        await vi.advanceTimersByTimeAsync(30_000);
        expect(room.findSeatByUserId("h2")?.autoManaged).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it("does not reset a timer when duplicate disconnect events arrive", async () => {
      vi.useFakeTimers();
      try {
        await startPlayingWithHumans();
        handler.handleDisconnect("h2");
        await vi.advanceTimersByTimeAsync(30_000);
        handler.handleDisconnect("h2");

        await vi.advanceTimersByTimeAsync(30_000);
        expect(room.findSeatByUserId("h2")?.autoManaged).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it("removes an unreconnected managed player from the room after settlement", async () => {
      await startPlayingWithHumans();
      const engine = handler["engines"].get(room.id)!;
      const seat = room.findSeatByUserId("h2")!;
      const player = engine.getState().players.find((p) => p.userId === "h2")!;
      seat.connected = false;
      seat.autoManaged = true;
      seat.chips = 123;
      player.chips = 123;
      engine.getState().phase = "settled";
      vi.mocked(addPoints).mockClear();

      await handler["handleHandEnd"](
        room,
        handler["engineGeneration"].get(room.id)!,
      );

      expect(room.findSeatByUserId("h2")).toBeUndefined();
      expect(room.isSpectator("h2")).toBe(false);
      expect(room.spectators.map((sp) => sp.userId)).not.toContain("h2");
      expect(addPoints).toHaveBeenCalledWith("h2", 123);
      expect(room.status).toBe("waiting");
    });

    it("disconnect → auto-manage → hand end leaves no spectator residue", async () => {
      vi.useFakeTimers();
      try {
        await startPlayingWithHumans();
        const engine = handler["engines"].get(room.id)!;

        handler.handleDisconnect("h2");
        await vi.advanceTimersByTimeAsync(60_000);
        expect(room.findSeatByUserId("h2")).toMatchObject({
          connected: false,
          autoManaged: true,
        });

        // Fold h1 out so the hand settles immediately.
        engine.handleAction("h1", "fold");
        await vi.advanceTimersByTimeAsync(0);
        expect(engine.getState().phase).toBe("settled");

        await vi.advanceTimersByTimeAsync(SETTLEMENT_WINDOW_MS + 1);

        expect(room.findSeatByUserId("h2")).toBeUndefined();
        expect(room.spectators.map((sp) => sp.userId)).not.toContain("h2");
      } finally {
        vi.useRealTimers();
      }
    });

    it("settles an active hold exactly once when moving a managed player", async () => {
      await startPlayingWithHumans();
      const engine = handler["engines"].get(room.id)!;
      const seat = room.findSeatByUserId("h2")!;
      const player = engine.getState().players.find((p) => p.userId === "h2")!;
      seat.connected = false;
      seat.autoManaged = true;
      seat.chips = 234;
      seat.buyInHoldOperationId = "hold-h2";
      player.chips = 234;
      engine.getState().phase = "settled";
      vi.mocked(addPoints).mockClear();
      vi.mocked(settleBuyInHold).mockClear();

      await handler["handleHandEnd"](
        room,
        handler["engineGeneration"].get(room.id)!,
      );

      expect(settleBuyInHold).toHaveBeenCalledWith("hold-h2", 234);
      expect(addPoints).not.toHaveBeenCalledWith("h2", expect.anything());
      expect(room.isSpectator("h2")).toBe(false);
    });
  });

  // ----------------------------------------------------------------
  // Voluntary reveal → profiling collection
  // ----------------------------------------------------------------

  describe("reveal profiling", () => {
    // Heads-up rigged hand: human flops a pair of aces, AI folds to the flop.
    async function playFoldWinHandOnFlop() {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      room.status = "playing";
      deckRig.cards = [
        card("A", "spades"),
        card("A", "clubs"), // h1 hole cards
        card("7", "hearts"),
        card("2", "diamonds"), // AI hole cards
        card("9", "diamonds"),
        card("4", "clubs"),
        card("3", "spades"), // flop
        card("K", "hearts"),
        card("8", "spades"),
      ];
      handler["startEngine"](room);
      deckRig.cards = null;
      const engine = handler["engines"].get(room.id)!;

      // Queue all AI decisions up front: the mocked LLM resolves instantly,
      // so the flop phase is too short-lived to observe deterministically.
      vi.mocked(callLlm).mockClear();
      vi.mocked(callLlm)
        .mockResolvedValueOnce({ action: "check" }) // preflop BB option
        .mockResolvedValueOnce({ action: "check" }) // flop BB checks
        .mockResolvedValueOnce({ action: "fold" }); // flop BB folds to a bet

      // Human (dealer/SB) completes; the AI checks the flop, then folds to
      // the human's flop bet → human fold win with the flop dealt, so the
      // revealed hand is evaluable.
      engine.handleAction("h1", "call", 1);
      await vi.waitFor(() => {
        const st = engine.getState();
        expect(st.phase).toBe("flop");
        expect(st.players.find((p) => p.isAi)?.hasActed).toBe(true);
      });
      engine.handleAction("h1", "raise", 2);
      await vi.waitFor(() => {
        expect(engine.getState().phase).toBe("settled");
      });
      return engine;
    }

    it("attaches a human's voluntary reveal to the just-settled record", async () => {
      const engine = await playFoldWinHandOnFlop();
      gateway.sent.length = 0;

      await handler.handleMessage("h1", "alice", "poker:reveal", {});

      expect(
        engine.getState().players.find((p) => p.userId === "h1")?.cardsRevealed,
      ).toBe(true);
      const records = profileStore.getRecentRecords(room.id, "h1");
      expect(records).toHaveLength(1);
      expect(records[0].revealedHandNames).toEqual({ h1: "一对 A" });
    });

    it("profiles AI players with hidden cards by default and never attaches a reveal to them", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      room.status = "playing";
      handler["startEngine"](room);
      const engine = handler["engines"].get(room.id)!;

      // Human folds preflop → AI wins by fold. AI winners hide like humans
      // unless the humanization roll chooses to reveal voluntarily.
      const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.999);
      try {
        engine.handleAction("h1", "fold");
        await vi.waitFor(() => {
          expect(engine.getState().phase).toBe("settled");
        });
      } finally {
        randomSpy.mockRestore();
      }
      const aiId = room.aiSeats()[0]!.userId!;
      expect(
        engine.getState().players.find((p) => p.userId === aiId)?.cardsRevealed,
      ).toBe(false);

      // AI hands are profiled now (AI-vs-AI mutual reading), but the reveal
      // flow must never attach a hand name to an AI record.
      const aiRecords = profileStore.getRecentRecords(room.id, aiId);
      expect(aiRecords).toHaveLength(1);
      expect(aiRecords[0].revealedHandNames).toEqual({});
      const humanRecords = profileStore.getRecentRecords(room.id, "h1");
      expect(humanRecords).toHaveLength(1);
      expect(humanRecords[0].revealedHandNames).toEqual({});
    });

    it("keeps broadcasting the reveal even when profiling throws", async () => {
      const engine = await playFoldWinHandOnFlop();
      const spy = vi
        .spyOn(engine, "getRevealedHandName")
        .mockImplementation(() => {
          throw new Error("boom");
        });
      gateway.sent.length = 0;

      await handler.handleMessage("h1", "alice", "poker:reveal", {});

      // The reveal broadcast (per-player poker:update) still went out.
      expect(
        gateway.sent.some(
          (m) => m.type === "poker:update" && m.userId === "h1",
        ),
      ).toBe(true);
      expect(
        engine.getState().players.find((p) => p.userId === "h1")?.cardsRevealed,
      ).toBe(true);
      expect(
        profileStore.getRecentRecords(room.id, "h1")[0].revealedHandNames,
      ).toEqual({});
      spy.mockRestore();
    });
  });

  // ----------------------------------------------------------------
  // Table chips aggregation (leaderboard support)
  // ----------------------------------------------------------------

  describe("getTableChipsByUserId", () => {
    it("reports seat chips while waiting", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      const aiId = room.aiSeats()[0]!.userId!;

      const chips = handler.getTableChipsByUserId();
      expect(chips.get("h1")).toBe(room.settings.minBuyIn);
      expect(chips.get(aiId)).toBe(room.settings.minBuyIn);
    });

    it("prefers engine state mid-hand and conserves chips + bet", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      const aiId = room.aiSeats()[0]!.userId!;
      room.status = "playing";
      handler["startEngine"](room);

      // Blinds move chips into bets; the per-player total must be conserved.
      const chips = handler.getTableChipsByUserId();
      expect(chips.get("h1")).toBe(room.settings.minBuyIn);
      expect(chips.get(aiId)).toBe(room.settings.minBuyIn);
    });

    it("keeps the settled snapshot unchanged while a hand is in progress", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      const aiId = room.aiSeats()[0]!.userId!;
      room.status = "playing";
      handler["startEngine"](room);

      const before = handler.getSettledTableChipsByUserId();
      const engine = handler["engines"].get(room.id)!;
      const player = engine.getState().players.find((p) => p.userId === "h1")!;
      player.chips = 1;
      player.bet = room.settings.bigBlind;
      player.totalBet = room.settings.bigBlind;

      expect(handler.getSettledTableChipsByUserId()).toEqual(before);
      expect(before.get("h1")).toBe(room.settings.minBuyIn);
      expect(before.get(aiId)).toBe(room.settings.minBuyIn);
    });

    it("does not request a leaderboard refresh for an individual action", async () => {
      await joinAndConfirm("h1", "alice");
      await addAiAs("h1");
      room.status = "playing";
      handler["startEngine"](room);
      gateway.requestLeaderboardRefresh.mockClear();

      const engine = handler["engines"].get(room.id)!;
      const current =
        engine.getState().players[engine.getState().currentPlayerIndex];
      if (current.userId !== "h1") throw new Error("test expected human turn");
      expect(
        await handler.handleMessage("h1", "alice", "poker:action", {
          action: "call",
        }),
      ).toBeUndefined();
      expect(gateway.requestLeaderboardRefresh).not.toHaveBeenCalled();
    });
  });
});

afterAll(() => {
  config.aiAccounts = ORIGINAL_AI_ACCOUNTS;
  config.aiProfileSummaryWindow = ORIGINAL_SUMMARY_WINDOW;
  config.aiProfileMinHands = ORIGINAL_MIN_HANDS;
  config.aiProfileSummaryEvery = ORIGINAL_SUMMARY_EVERY;
});
