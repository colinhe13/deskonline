import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../db/client.js", () => ({
  prisma: {
    user: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    aiPersona: { upsert: vi.fn(), update: vi.fn() },
    aiLesson: {
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    aiHandSummary: {
      createMany: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      deleteMany: vi.fn(),
      count: vi.fn().mockResolvedValue(0),
    },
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

vi.mock("../voice/livekit.service.js", () => ({
  livekitService: {
    getRoomName: () => "room",
    generateToken: async () => "token",
    getClientUrl: () => "ws://localhost:7880",
  },
}));

vi.mock("../ai/llm.client.js", () => ({
  callLlm: vi.fn(),
}));

// Deterministic dealing: identity shuffle, deck order rigged per test.
const deckRig = vi.hoisted(() => ({ cards: null as unknown[] | null }));
vi.mock("../poker/deck.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../poker/deck.js")>();
  return {
    ...actual,
    createDeck: () =>
      deckRig.cards
        ? ([...deckRig.cards] as ReturnType<typeof actual.createDeck>)
        : actual.createDeck(),
    shuffle: (deck: unknown[]) => deck,
  };
});

import { callLlm } from "../ai/llm.client.js";
import { LobbyHandler } from "../lobby/lobby.handler.js";
import { roomManager } from "../lobby/room.manager.js";
import { Room } from "../lobby/room.js";
import { PokerEngine } from "../poker/engine.js";
import { profileStore } from "../ai/profiling/store.js";
import { adviceStore } from "../ai/advice/store.js";
import { generateAdvice } from "../ai/advice/advice.js";
import { computePotOdds } from "../ai/advice/equity.js";
import type { Card } from "../poker/types.js";

const card = (rank: string, suit: string): Card =>
  ({ rank, suit }) as unknown as Card;

// Hero holds As Ad; opponent Kh Kd; remaining deck irrelevant preflop.
const RIGGED_DECK = [
  card("A", "spades"),
  card("A", "diamonds"),
  card("K", "hearts"),
  card("K", "diamonds"),
  card("2", "clubs"),
  card("3", "clubs"),
  card("4", "clubs"),
  card("5", "clubs"),
  card("6", "clubs"),
];

const validLlmOutput = {
  handStrength: "口袋 A，翻前最强起手。",
  gto: { action: "raise", frequency: "100% 加注", reason: "价值加注" },
  exploits: [],
  opponentRanges: [
    {
      seatIndex: 1,
      rangeText: "中等对子以上",
      holdings: [
        { pattern: "TT", weight: 3 },
        { pattern: "AKo", weight: 1 },
      ],
    },
  ],
  boardAnalysis: "无公共牌。",
  blockerNotes: "手持双 A，阻断对手 AA/AK。",
};

function makeFakeGateway() {
  const sent: { userId: string; type: string; payload: unknown }[] = [];
  return {
    sent,
    sendToUser: vi.fn((userId: string, type: string, payload: unknown) => {
      sent.push({ userId, type, payload });
    }),
    broadcast: vi.fn(),
    broadcastAll: vi.fn(),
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

function seatPlayer(room: Room, index: number, userId: string) {
  const seat = room.seats[index];
  seat.userId = userId;
  seat.username = userId;
  seat.chips = 1000;
  seat.buyIn = 1000;
  seat.connected = true;
  seat.confirmed = true;
}

function buildEngine(): PokerEngine {
  const engine = new PokerEngine(
    [
      { userId: "h1", username: "h1", seatIndex: 0, chips: 1000 },
      { userId: "h2", username: "h2", seatIndex: 1, chips: 1000 },
    ],
    1,
    2,
    0,
    () => undefined,
  );
  engine.startHand();
  return engine;
}

describe("generateAdvice", () => {
  let engine: PokerEngine;

  beforeEach(() => {
    vi.clearAllMocks();
    deckRig.cards = RIGGED_DECK;
    engine = buildEngine();
    adviceStore.clearRoom("roomX");
  });

  it("builds context only from the player-visible view (isolation)", async () => {
    vi.mocked(callLlm).mockResolvedValue(validLlmOutput);
    await generateAdvice(engine, "roomX", "h1");

    expect(callLlm).toHaveBeenCalledTimes(1);
    const userContent = vi.mocked(callLlm).mock.calls[0][1];
    // Hero cards present, opponent hole cards absent.
    expect(userContent).toContain("As");
    expect(userContent).toContain("Ad");
    expect(userContent).not.toContain("Kh");
    expect(userContent).not.toContain("Kd");
  });

  it("returns full advice with metrics and decision point", async () => {
    vi.mocked(callLlm).mockResolvedValue(validLlmOutput);
    const result = await generateAdvice(engine, "roomX", "h1");

    expect(result.status).toBe("full");
    expect(result.llm?.gto.action).toBe("raise");
    // Preflop: no made hand yet.
    expect(result.metrics.madeHandName).toBeNull();
    // SB faces the BB: toCall 1 into pot 3 -> required equity 0.25.
    expect(result.metrics.potOdds).toEqual({ toCall: 1, requiredEquity: 0.25 });
    expect(result.metrics.equity).not.toBeNull();
    expect(result.metrics.equityIterations).toBeGreaterThan(0);
    expect(result.decisionPoint.phase).toBe("preflop");
    expect(result.decisionPoint.handNumber).toBe(1);
    expect(result.opponentRanges).toHaveLength(1);
    expect(result.opponentRanges[0].username).toBe("h2");
    expect(result.opponentRanges[0].holdings).toHaveLength(2);
    expect(adviceStore.get("roomX", "h1")).toEqual(result);
  });

  it("degrades to metrics-only when the LLM returns null", async () => {
    vi.mocked(callLlm).mockResolvedValue(null);
    const result = await generateAdvice(engine, "roomX", "h1");

    expect(result.status).toBe("metrics-only");
    expect(result.llm).toBeUndefined();
    expect(result.opponentRanges[0].holdings).toHaveLength(0);
    expect(result.opponentRanges[0].rangeText).toBe("随机范围");
    // Equity still computed against the random-hand fallback.
    expect(result.metrics.equity).not.toBeNull();
  });

  it("degrades to metrics-only when the LLM output fails validation", async () => {
    vi.mocked(callLlm).mockResolvedValue({ gto: { action: "dance" } });
    const result = await generateAdvice(engine, "roomX", "h1");
    expect(result.status).toBe("metrics-only");
  });

  it("salvages output missing optional prose fields with defaults", async () => {
    vi.mocked(callLlm).mockResolvedValue({
      handStrength: "口袋 A。",
      gto: { action: "raise" },
    });
    const result = await generateAdvice(engine, "roomX", "h1");
    expect(result.status).toBe("full");
    expect(result.llm?.gto.frequency).toBe("");
    expect(result.llm?.boardAnalysis).toBe("");
    expect(result.llm?.blockerNotes).toBe("");
    expect(result.llm?.exploits).toEqual([]);
  });
});

describe("computePotOdds", () => {
  it("computes required equity and returns null when nothing to call", () => {
    expect(computePotOdds(90, 10)).toEqual({ toCall: 10, requiredEquity: 0.1 });
    expect(computePotOdds(90, 0)).toBeNull();
  });
});

describe("handleAdviceRequest guards", () => {
  let gateway: ReturnType<typeof makeFakeGateway>;
  let handler: LobbyHandler;
  let room: Room;
  let engine: PokerEngine;

  beforeEach(() => {
    vi.clearAllMocks();
    deckRig.cards = RIGGED_DECK;
    gateway = makeFakeGateway();
    handler = new LobbyHandler(gateway as never);
    room = roomManager.getRoom("main")!;
    resetRoom(room);
    seatPlayer(room, 0, "h1");
    seatPlayer(room, 1, "h2");
    room.status = "playing";
    engine = buildEngine();
    handler["engines"].set(room.id, engine);
    handler["engineGeneration"].set(room.id, 1);
    profileStore.clearRoom(room.id);
    adviceStore.clearRoom(room.id);
    vi.mocked(callLlm).mockResolvedValue(validLlmOutput);
  });

  afterEach(() => {
    handler["engines"].clear();
    handler["engineGeneration"].clear();
    resetRoom(room);
    profileStore.clearRoom(room.id);
    adviceStore.clearRoom(room.id);
  });

  it("rejects players whose turn it is not", () => {
    handler["handleAdviceRequest"]("h2");
    expect(gateway.sendToUser).toHaveBeenCalledWith(
      "h2",
      "poker:advice:result",
      { ok: false, reason: "not-your-turn" },
    );
  });

  it("rejects users not seated in any room", () => {
    handler["handleAdviceRequest"]("ghost");
    expect(gateway.sendToUser).toHaveBeenCalledWith(
      "ghost",
      "poker:advice:result",
      { ok: false, reason: "not-seated" },
    );
  });

  it("rejects when no hand is running", () => {
    handler["engines"].delete(room.id);
    handler["handleAdviceRequest"]("h1");
    expect(gateway.sendToUser).toHaveBeenCalledWith(
      "h1",
      "poker:advice:result",
      { ok: false, reason: "no-hand" },
    );
  });

  it("delivers advice to the acting player only", async () => {
    handler["handleAdviceRequest"]("h1");
    await vi.waitFor(() => expect(gateway.sendToUser).toHaveBeenCalled());
    expect(gateway.sendToUser).toHaveBeenCalledTimes(1);
    const [userId, type, payload] = gateway.sendToUser.mock.calls[0];
    expect(userId).toBe("h1");
    expect(type).toBe("poker:advice:result");
    expect((payload as { ok: boolean }).ok).toBe(true);
  });

  it("blocks duplicate requests while one is in flight", async () => {
    let resolveLlm!: (value: unknown) => void;
    vi.mocked(callLlm).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveLlm = resolve;
      }),
    );

    handler["handleAdviceRequest"]("h1");
    await vi.waitFor(() =>
      expect(adviceStore.hasInFlight(room.id, "h1")).toBe(true),
    );

    handler["handleAdviceRequest"]("h1");
    expect(gateway.sendToUser).toHaveBeenCalledWith(
      "h1",
      "poker:advice:result",
      { ok: false, reason: "in-flight" },
    );

    resolveLlm(validLlmOutput);
    await vi.waitFor(() =>
      expect(adviceStore.hasInFlight(room.id, "h1")).toBe(false),
    );
  });

  it("drops results generated for a rebuilt engine", async () => {
    let resolveLlm!: (value: unknown) => void;
    vi.mocked(callLlm).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveLlm = resolve;
      }),
    );

    handler["handleAdviceRequest"]("h1");
    await vi.waitFor(() => expect(callLlm).toHaveBeenCalled());
    // Simulate the hand ending and a new engine being dealt.
    handler["engineGeneration"].set(room.id, 2);

    resolveLlm(validLlmOutput);
    await vi.waitFor(() =>
      expect(adviceStore.hasInFlight(room.id, "h1")).toBe(false),
    );
    expect(gateway.sendToUser).not.toHaveBeenCalled();
  });
});
