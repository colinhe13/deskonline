import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
} from "vitest";

const prismaProfileMock = vi.hoisted(() => ({
  findMany: vi.fn(),
  findUnique: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock("../db/client.js", () => ({
  prisma: { playerPokerProfile: prismaProfileMock },
}));

vi.mock("../ai/accounts.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../ai/accounts.js")>();
  return {
    ...actual,
    isAiUserId: (id: string) => id.startsWith("ai-") || actual.isAiUserId(id),
  };
});

import {
  LONG_TERM_EFFECTIVE_CAP,
  LONG_TERM_PRIOR_WEIGHT_CAP,
  addStats,
  blendProfiles,
  detectSessionShift,
  mergeWithDecay,
  scaleStats,
} from "../ai/profiling/longTerm.js";
import {
  accumulateHumanHandForLongTerm,
  clearLongTermRoom,
  flushLongTermProfiles,
  getCachedLongTermProfile,
  preloadLongTermProfiles,
  recordLongTermNote,
  resetLongTermProfileStoreForTests,
} from "../ai/profiling/persist.js";
import { ProfileStore } from "../ai/profiling/store.js";
import {
  PROFILE_SUMMARY_SYSTEM_PROMPT,
  buildSummaryInput,
} from "../ai/profiling/summarizer.js";
import {
  applyHandToStats,
  computeRates,
  createStats,
} from "../ai/profiling/stats.js";
import { buildDecisionContext } from "../ai/prompt.js";
import type {
  HandRecord,
  OpponentProfile,
  PlayerStats,
  ProfileView,
} from "../ai/profiling/types.js";
import type { Card, GameState, PlayerState } from "../poker/types.js";

function statsWith(overrides: Partial<PlayerStats> = {}): PlayerStats {
  return { ...createStats(), ...overrides };
}

function handRecord(
  userId: string,
  handNumber = 1,
  preflopAction: "call" | "fold" | "raise" = "call",
): HandRecord {
  return {
    actions: [
      { street: "preflop", userId, action: preflopAction, amount: 2 },
    ],
    winners: [{ userId, amount: 4 }],
    showdownParticipantIds: [],
    revealedHandNames: {},
    handNumber,
  };
}

// ---------------------------------------------------------------------------
// Pure functions
// ---------------------------------------------------------------------------

describe("longTerm pure functions", () => {
  it("scaleStats and addStats operate on all 13 counters", () => {
    const base = statsWith({
      hands: 10,
      vpipHands: 4,
      pfrHands: 2,
      threeBetHands: 1,
      threeBetOpps: 3,
      postflopAggr: 5,
      postflopCalls: 4,
      foldToRaiseOpps: 6,
      foldToRaiseFolds: 2,
      foldToCbetOpps: 5,
      foldToCbetFolds: 3,
      sawFlopHands: 8,
      showdownHands: 2,
    });
    const scaled = scaleStats(base, 0.5);
    expect(scaled).toEqual({
      hands: 5,
      vpipHands: 2,
      pfrHands: 1,
      threeBetHands: 0.5,
      threeBetOpps: 1.5,
      postflopAggr: 2.5,
      postflopCalls: 2,
      foldToRaiseOpps: 3,
      foldToRaiseFolds: 1,
      foldToCbetOpps: 2.5,
      foldToCbetFolds: 1.5,
      sawFlopHands: 4,
      showdownHands: 1,
    });
    expect(addStats(base, scaled)).toEqual({
      hands: 15,
      vpipHands: 6,
      pfrHands: 3,
      threeBetHands: 1.5,
      threeBetOpps: 4.5,
      postflopAggr: 7.5,
      postflopCalls: 6,
      foldToRaiseOpps: 9,
      foldToRaiseFolds: 3,
      foldToCbetOpps: 7.5,
      foldToCbetFolds: 4.5,
      sawFlopHands: 12,
      showdownHands: 3,
    });
  });

  it("mergeWithDecay adds directly below the cap", () => {
    const base = statsWith({ hands: 100, vpipHands: 30, showdownHands: 10 });
    const delta = statsWith({ hands: 20, vpipHands: 10, showdownHands: 5 });
    const merged = mergeWithDecay(base, delta);
    expect(merged.hands).toBe(120);
    expect(merged.vpipHands).toBe(40);
    expect(merged.showdownHands).toBe(15);
  });

  it("mergeWithDecay soft-caps at 150 hands preserving every ratio", () => {
    // 140 old hands with 40% VPIP + 20 new hands with 80% VPIP.
    const base = statsWith({
      hands: 140,
      vpipHands: 56,
      pfrHands: 28,
      sawFlopHands: 100,
      showdownHands: 40,
    });
    const delta = statsWith({
      hands: 20,
      vpipHands: 16,
      pfrHands: 8,
      sawFlopHands: 16,
      showdownHands: 8,
    });
    const merged = mergeWithDecay(base, delta);
    expect(LONG_TERM_EFFECTIVE_CAP).toBe(150);
    expect(merged.hands).toBeCloseTo(150, 6);
    // Raw sums: vpip 72/160 = 45%; pfr 36/160 = 22.5%; wtsd 48/160 = 30%.
    // Scaling keeps the same ratios after blending the new sample in.
    expect(merged.vpipHands / merged.hands).toBeCloseTo(72 / 160, 6);
    expect(merged.pfrHands / merged.hands).toBeCloseTo(36 / 160, 6);
    expect(merged.showdownHands / merged.sawFlopHands).toBeCloseTo(
      48 / 116,
      6,
    );
    // The new looser sample lifts VPIP from 40% toward 45%.
    const rates = computeRates(merged);
    expect(rates.hands).toBe(150);
    expect(rates.vpip).toBe(45);
    expect(rates.vpip!).toBeGreaterThan(40);
  });

  it("mergeWithDecay keeps values untouched when cap is disabled", () => {
    const base = statsWith({ hands: 140 });
    const delta = statsWith({ hands: 20 });
    expect(mergeWithDecay(base, delta, 0).hands).toBe(160);
  });

  it("blendProfiles handles pure long-term, pure session and empty inputs", () => {
    const longTerm = statsWith({ hands: 30, vpipHands: 12 });
    const session = statsWith({ hands: 8, vpipHands: 6 });

    expect(blendProfiles(null, session)).toEqual(session);
    expect(blendProfiles(statsWith(), session)).toEqual(session);
    expect(blendProfiles(longTerm, null)).toEqual(longTerm);
    expect(blendProfiles(longTerm, statsWith())).toEqual(longTerm);
    expect(blendProfiles(null, null)).toEqual(createStats());
  });

  it("blendProfiles caps the long-term prior at 45 hands so session play dominates", () => {
    // 150 long-term hands at 40% VPIP (60 vpip hands), 15 session hands at 100%.
    const longTerm = statsWith({ hands: 150, vpipHands: 60 });
    const session = statsWith({ hands: 15, vpipHands: 15 });
    const blended = blendProfiles(longTerm, session);
    expect(LONG_TERM_PRIOR_WEIGHT_CAP).toBe(45);
    // Prior scaled to 45 hands → 18 vpip hands; + session 15 = 33 of 60.
    expect(blended.hands).toBeCloseTo(60, 6);
    expect(blended.vpipHands).toBeCloseTo(33, 6);
    expect(computeRates(blended).vpip).toBe(55);
    expect(computeRates(blended).hands).toBe(60);
  });

  describe("detectSessionShift", () => {
    it("returns null when either sample is too small", () => {
      const long = statsWith({ hands: 20, vpipHands: 4 });
      const session = statsWith({ hands: 12, vpipHands: 10 });
      expect(detectSessionShift(null, session)).toBeNull();
      expect(detectSessionShift(long, null)).toBeNull();
      expect(
        detectSessionShift(statsWith({ hands: 14, vpipHands: 2 }), session),
      ).toBeNull();
      expect(
        detectSessionShift(long, statsWith({ hands: 9, vpipHands: 9 })),
      ).toBeNull();
    });

    it("flags a VPIP surge or drop of at least 15 points", () => {
      const longLoose = statsWith({ hands: 20, vpipHands: 5 }); // 25%
      const sessionLoose = statsWith({ hands: 12, vpipHands: 6 }); // 50%
      const looseNote = detectSessionShift(longLoose, sessionLoose);
      expect(looseNote).toContain("本场比平时明显更松");
      expect(looseNote).toContain("VPIP 25%→50%");

      const longTight = statsWith({ hands: 20, vpipHands: 10 }); // 50%
      const sessionTight = statsWith({ hands: 12, vpipHands: 3 }); // 25%
      const tightNote = detectSessionShift(longTight, sessionTight);
      expect(tightNote).toContain("本场比平时明显更紧");
      expect(tightNote).toContain("VPIP 50%→25%");
    });

    it("flags an aggression-factor surge or collapse", () => {
      const longCalm = statsWith({
        hands: 20,
        vpipHands: 5,
        postflopAggr: 2,
        postflopCalls: 4,
      }); // af 0.5
      const sessionAggro = statsWith({
        hands: 12,
        vpipHands: 3,
        postflopAggr: 5,
        postflopCalls: 2,
      }); // af 2.5
      const surge = detectSessionShift(longCalm, sessionAggro)!;
      expect(surge).toContain("本场进攻性骤增");
      expect(surge).toContain("AF 0.5→2.5");

      const longAggro = statsWith({
        hands: 20,
        vpipHands: 5,
        postflopAggr: 6,
        postflopCalls: 2,
      }); // af 3
      const sessionPassive = statsWith({
        hands: 12,
        vpipHands: 3,
        postflopAggr: 1,
        postflopCalls: 2,
      }); // af 0.5
      expect(detectSessionShift(longAggro, sessionPassive)).toContain(
        "本场转趋被动",
      );
    });

    it("flags fold-to-raise shifts with enough opportunities and caps at 2 notes", () => {
      const long = statsWith({
        hands: 20,
        vpipHands: 5,
        foldToRaiseOpps: 5,
        foldToRaiseFolds: 1, // 20%
      });
      const sessionTight = statsWith({
        hands: 12,
        vpipHands: 8, // +40 VPIP also triggers a note
        foldToRaiseOpps: 4,
        foldToRaiseFolds: 3, // 75%
      });
      const note = detectSessionShift(long, sessionTight)!;
      expect(note).toContain("本场比平时明显更松");
      expect(note).toContain("本场面对加注弃牌率骤升");
      // Capped at two notes joined by the Chinese semicolon.
      expect(note.split("；")).toHaveLength(2);

      // Too few opportunities → no fold note, no other shifts.
      const lowOpps = statsWith({
        hands: 12,
        vpipHands: 3,
        foldToRaiseOpps: 2,
        foldToRaiseFolds: 2,
      });
      const base = statsWith({
        hands: 20,
        vpipHands: 5,
        foldToRaiseOpps: 5,
        foldToRaiseFolds: 1,
      });
      expect(detectSessionShift(base, lowOpps)).toBeNull();
    });
  });
});

// ---------------------------------------------------------------------------
// ProfileStore dual-layer view
// ---------------------------------------------------------------------------

describe("ProfileStore dual-layer baseline", () => {
  let store: ProfileStore;
  beforeEach(() => {
    store = new ProfileStore();
  });

  it("seats a veteran as immediately ready with long-term stats and note", () => {
    store.attachLongTermBaseline("room1", "u1", "alice", {
      stats: statsWith({ hands: 20, vpipHands: 10, pfrHands: 4 }),
      totalHandsPlayed: 200,
      note: "长期紧凶",
    });
    const [view] = store.getViews("room1");
    expect(view).toMatchObject({
      userId: "u1",
      username: "alice",
      isAi: false,
      hands: 20,
      sessionHands: 0,
      totalHands: 200,
      ready: true,
      note: "长期紧凶",
    });
    expect(view.stats?.vpip).toBe(50);
    expect(view.sessionShift).toBeUndefined();
  });

  it("blends session hands into the locked baseline without double counting", () => {
    store.attachLongTermBaseline("room1", "u1", "alice", {
      stats: statsWith({ hands: 20, vpipHands: 10 }),
      totalHandsPlayed: 200,
      note: "长期紧凶",
    });
    for (let i = 0; i < 5; i++) {
      store.recordHand("room1", "u1", "alice", handRecord("u1", i + 1));
    }
    // Re-attaching later (e.g. repeated hydrate) must not overwrite baseline.
    store.attachLongTermBaseline("room1", "u1", "alice", {
      stats: statsWith({ hands: 99, vpipHands: 99 }),
      totalHandsPlayed: 999,
      note: "不应覆盖",
    });
    const [view] = store.getViews("room1");
    expect(view.hands).toBe(25);
    expect(view.sessionHands).toBe(5);
    expect(view.totalHands).toBe(205);
    // 10 baseline vpip hands + 5 session vpip hands = 15/25 = 60%.
    expect(view.stats?.vpip).toBe(60);
    expect(view.note).toBe("长期紧凶");
  });

  it("attaches a baseline to an existing session profile and backfills note", () => {
    for (let i = 0; i < 4; i++) {
      store.recordHand("room1", "u1", "alice", handRecord("u1", i + 1));
    }
    store.attachLongTermBaseline("room1", "u1", "alice", {
      stats: statsWith({ hands: 30, vpipHands: 6 }),
      totalHandsPlayed: 300,
      note: "长期松浪",
    });
    const profile = store.getProfile("room1", "u1")!;
    expect(profile.stats.hands).toBe(4);
    expect(profile.longTermBaseline?.stats.hands).toBe(30);
    expect(profile.note).toBe("长期松浪");
    expect(profile.longTermBaseline?.totalHandsPlayed).toBe(300);
  });

  it("emits sessionShift when session VPIP deviates sharply from the baseline", () => {
    store.attachLongTermBaseline("room1", "u1", "alice", {
      stats: statsWith({ hands: 20, vpipHands: 5 }), // 25%
      totalHandsPlayed: 200,
      note: "长期紧",
    });
    for (let i = 0; i < 12; i++) {
      store.recordHand("room1", "u1", "alice", handRecord("u1", i + 1));
    }
    const [view] = store.getViews("room1");
    expect(view.sessionHands).toBe(12);
    expect(view.totalHands).toBe(212);
    expect(view.sessionShift).toContain("本场比平时明显更松");
    expect(view.sessionShift).toContain("VPIP 25%→100%");
  });

  it("hides stats and sessionShift below the minimum sample threshold", () => {
    store.attachLongTermBaseline("room1", "u1", "alice", {
      stats: statsWith({ hands: 3, vpipHands: 1 }),
      totalHandsPlayed: 3,
      note: "太少",
    });
    const [view] = store.getViews("room1");
    expect(view.ready).toBe(false);
    expect(view.stats).toBeNull();
    expect(view.note).toBeNull();
    expect(view.sessionShift).toBeUndefined();
    expect(view.hands).toBe(3);
    expect(view.sessionHands).toBe(0);
    expect(view.totalHands).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Persistence layer (mocked prisma.playerPokerProfile)
// ---------------------------------------------------------------------------

interface RowLike {
  userId: string;
  hands: number;
  vpipHands: number;
  pfrHands: number;
  threeBetHands: number;
  threeBetOpps: number;
  postflopAggr: number;
  postflopCalls: number;
  foldToRaiseOpps: number;
  foldToRaiseFolds: number;
  foldToCbetOpps: number;
  foldToCbetFolds: number;
  sawFlopHands: number;
  showdownHands: number;
  totalHandsPlayed: number;
  longTermNote: string | null;
}

function dbRow(overrides: Partial<RowLike> = {}): RowLike {
  return {
    userId: "u1",
    hands: 0,
    vpipHands: 0,
    pfrHands: 0,
    threeBetHands: 0,
    threeBetOpps: 0,
    postflopAggr: 0,
    postflopCalls: 0,
    foldToRaiseOpps: 0,
    foldToRaiseFolds: 0,
    foldToCbetOpps: 0,
    foldToCbetFolds: 0,
    sawFlopHands: 0,
    showdownHands: 0,
    totalHandsPlayed: 0,
    longTermNote: null,
    ...overrides,
  };
}

describe("long-term persist layer", () => {
  let dbRows: Map<string, RowLike>;

  beforeEach(() => {
    resetLongTermProfileStoreForTests();
    prismaProfileMock.findMany.mockReset();
    prismaProfileMock.findUnique.mockReset();
    prismaProfileMock.upsert.mockReset();
    dbRows = new Map();
    prismaProfileMock.findUnique.mockImplementation(
      async ({ where }: { where: { userId: string } }) =>
        dbRows.get(where.userId) ?? null,
    );
    prismaProfileMock.upsert.mockImplementation(
      async ({
        where,
        update,
        create,
      }: {
        where: { userId: string };
        update: Partial<RowLike>;
        create: RowLike;
      }) => {
        const next = dbRows.has(where.userId)
          ? { ...dbRows.get(where.userId)!, ...update }
          : { ...create };
        dbRows.set(where.userId, next);
        return next;
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("preloads human profiles, skips AI accounts, and isolates cache copies", async () => {
    prismaProfileMock.findMany.mockResolvedValue([
      dbRow({
        userId: "u1",
        hands: 20,
        vpipHands: 10,
        totalHandsPlayed: 100,
        longTermNote: "长期紧凶",
      }),
    ]);
    const loaded = await preloadLongTermProfiles(["u1", "ai-1", "u2"]);
    expect(prismaProfileMock.findMany).toHaveBeenCalledWith({
      where: { userId: { in: ["u1", "u2"] } },
    });
    expect(loaded.get("u1")?.stats.hands).toBe(20);
    expect(loaded.get("u1")?.totalHandsPlayed).toBe(100);
    expect(loaded.get("u1")?.note).toBe("长期紧凶");
    expect(loaded.has("u2")).toBe(false);

    const cached = getCachedLongTermProfile("u1")!;
    cached.stats.hands = 999;
    cached.note = "tampered";
    const fresh = getCachedLongTermProfile("u1")!;
    expect(fresh.stats.hands).toBe(20);
    expect(fresh.note).toBe("长期紧凶");

    // AI-only lists never touch the DB.
    prismaProfileMock.findMany.mockClear();
    const empty = await preloadLongTermProfiles(["ai-1"]);
    expect(empty.size).toBe(0);
    expect(prismaProfileMock.findMany).not.toHaveBeenCalled();
  });

  it("degrades silently when the preload query fails", async () => {
    prismaProfileMock.findMany.mockResolvedValueOnce([
      dbRow({ userId: "u1", hands: 20, totalHandsPlayed: 20 }),
    ]);
    await preloadLongTermProfiles(["u1"]);
    prismaProfileMock.findMany.mockRejectedValueOnce(new Error("db down"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await preloadLongTermProfiles(["u1", "u9"]);
    expect(result.has("u1")).toBe(true);
    expect(result.has("u9")).toBe(false);
    expect(warn).toHaveBeenCalled();
  });

  it("accumulates hands and notes, flushes into an upsert, and clears pending", async () => {
    accumulateHumanHandForLongTerm("r1", "u1", handRecord("u1", 1));
    accumulateHumanHandForLongTerm("r1", "u1", handRecord("u1", 2));
    recordLongTermNote("r1", "u1", "本场很松");
    await flushLongTermProfiles("r1");

    expect(prismaProfileMock.upsert).toHaveBeenCalledTimes(1);
    expect(dbRows.get("u1")).toMatchObject({
      userId: "u1",
      hands: 2,
      vpipHands: 2,
      totalHandsPlayed: 2,
      longTermNote: "本场很松",
    });
    expect(getCachedLongTermProfile("u1")).toMatchObject({
      totalHandsPlayed: 2,
      note: "本场很松",
    });
    expect(getCachedLongTermProfile("u1")!.stats.hands).toBe(2);

    // Pending buffer is empty: a second flush is a no-op.
    prismaProfileMock.upsert.mockClear();
    prismaProfileMock.findUnique.mockClear();
    await flushLongTermProfiles("r1");
    expect(prismaProfileMock.findUnique).not.toHaveBeenCalled();
    expect(prismaProfileMock.upsert).not.toHaveBeenCalled();
  });

  it("merges with the existing DB row and keeps its note unless a new one arrives", async () => {
    dbRows.set(
      "u1",
      dbRow({
        userId: "u1",
        hands: 4,
        vpipHands: 2,
        totalHandsPlayed: 40,
        longTermNote: "旧评语",
      }),
    );
    accumulateHumanHandForLongTerm("r1", "u1", handRecord("u1", 1));
    await flushLongTermProfiles("r1");
    expect(dbRows.get("u1")).toMatchObject({
      hands: 5,
      vpipHands: 3,
      totalHandsPlayed: 41,
      longTermNote: "旧评语",
    });
    expect(prismaProfileMock.upsert.mock.calls[0][0].update).toMatchObject({
      hands: 5,
      totalHandsPlayed: 41,
      longTermNote: "旧评语",
    });
  });

  it("skips AI users entirely", async () => {
    accumulateHumanHandForLongTerm("r1", "ai-1", handRecord("ai-1", 1));
    recordLongTermNote("r1", "ai-1", "AI 评语");
    await flushLongTermProfiles("r1");
    expect(prismaProfileMock.findUnique).not.toHaveBeenCalled();
    expect(prismaProfileMock.upsert).not.toHaveBeenCalled();
    expect(getCachedLongTermProfile("ai-1")).toBeNull();
  });

  it("updates the cached note immediately and supports per-user flush", async () => {
    const rowU1 = dbRow({
      userId: "u1",
      hands: 20,
      totalHandsPlayed: 20,
      longTermNote: "旧",
    });
    const rowU2 = dbRow({
      userId: "u2",
      hands: 20,
      totalHandsPlayed: 20,
      longTermNote: null,
    });
    dbRows.set("u1", rowU1);
    dbRows.set("u2", rowU2);
    prismaProfileMock.findMany.mockResolvedValue([rowU1, rowU2]);
    await preloadLongTermProfiles(["u1", "u2"]);
    recordLongTermNote("r1", "u1", "新评语");
    expect(getCachedLongTermProfile("u1")!.note).toBe("新评语");

    accumulateHumanHandForLongTerm("r1", "u1", handRecord("u1", 1));
    accumulateHumanHandForLongTerm("r1", "u2", handRecord("u2", 1));
    await flushLongTermProfiles("r1", "u1");
    expect(dbRows.get("u1")?.totalHandsPlayed).toBe(21);
    expect(dbRows.get("u1")?.longTermNote).toBe("新评语");
    expect(dbRows.get("u2")?.totalHandsPlayed).toBe(20);

    await flushLongTermProfiles("r1");
    expect(dbRows.get("u2")?.totalHandsPlayed).toBe(21);
  });

  it("preserves increments that arrive during an in-flight flush and serializes concurrent flushes", async () => {
    accumulateHumanHandForLongTerm("r1", "u1", handRecord("u1", 1));

    // Hold the first findUnique open so the second hand lands mid-flight.
    let releaseFind!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFind = resolve;
    });
    let firstCall = true;
    const baseFind = prismaProfileMock.findUnique.getMockImplementation()!;
    prismaProfileMock.findUnique.mockImplementation(
      async (args: { where: { userId: string } }) => {
        if (firstCall) {
          firstCall = false;
          await gate;
        }
        return baseFind(args);
      },
    );

    const flush1 = flushLongTermProfiles("r1");
    await vi.waitFor(() => {
      expect(prismaProfileMock.findUnique).toHaveBeenCalledTimes(1);
    });
    accumulateHumanHandForLongTerm("r1", "u1", handRecord("u1", 2));
    const flush2 = flushLongTermProfiles("r1");
    releaseFind();
    await Promise.all([flush1, flush2]);

    // Both hands made it to the DB, and the first flush only wrote its snapshot.
    expect(prismaProfileMock.upsert.mock.calls[0][0].create).toMatchObject({
      hands: 1,
      totalHandsPlayed: 1,
    });
    expect(dbRows.get("u1")?.hands).toBe(2);
    expect(dbRows.get("u1")?.totalHandsPlayed).toBe(2);
  });

  it("retains pending increments when the DB write fails and retries on the next flush", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    prismaProfileMock.upsert.mockRejectedValueOnce(new Error("db down"));
    accumulateHumanHandForLongTerm("r1", "u1", handRecord("u1", 1));
    await expect(flushLongTermProfiles("r1")).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalled();
    expect(dbRows.get("u1")).toBeUndefined();

    await flushLongTermProfiles("r1");
    expect(dbRows.get("u1")?.hands).toBe(1);
    expect(dbRows.get("u1")?.totalHandsPlayed).toBe(1);
  });

  it("clearLongTermRoom drops buffered increments and reset clears cache", async () => {
    accumulateHumanHandForLongTerm("r1", "u1", handRecord("u1", 1));
    clearLongTermRoom("r1");
    await flushLongTermProfiles("r1");
    expect(prismaProfileMock.upsert).not.toHaveBeenCalled();

    prismaProfileMock.findMany.mockResolvedValue([
      dbRow({ userId: "u1", hands: 5, totalHandsPlayed: 5 }),
    ]);
    await preloadLongTermProfiles(["u1"]);
    expect(getCachedLongTermProfile("u1")).not.toBeNull();
    resetLongTermProfileStoreForTests();
    expect(getCachedLongTermProfile("u1")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Summarizer + prompt integration
// ---------------------------------------------------------------------------

describe("summarizer previousNote and prompt sessionShift", () => {
  function makeProfile(
    overrides: Partial<OpponentProfile> = {},
  ): OpponentProfile {
    return {
      userId: "u1",
      username: "alice",
      stats: createStats(),
      note: null,
      handsSinceLastSummary: 0,
      lastUpdatedAt: "2026-12-17T00:00:00.000Z",
      ...overrides,
    };
  }

  it("includes previousNote and blended stats without leaking cards", () => {
    expect(PROFILE_SUMMARY_SYSTEM_PROMPT).toContain("previousNote");
    expect(PROFILE_SUMMARY_SYSTEM_PROMPT).toContain("历史长期印象");

    const sessionStats = createStats();
    for (let i = 0; i < 12; i++) {
      applyHandToStats(sessionStats, handRecord("u1", i + 1), "u1");
    }
    const profile = makeProfile({
      stats: sessionStats,
      note: null,
      longTermBaseline: {
        stats: statsWith({ hands: 20, vpipHands: 5 }), // 25%
        totalHandsPlayed: 200,
        note: "长期紧凶",
      },
    });
    const input = buildSummaryInput(profile, [handRecord("u1", 13)]);
    const parsed = JSON.parse(input) as Record<string, unknown>;
    expect(parsed.previousNote).toBe("长期紧凶");
    expect(parsed.sessionHands).toBe(12);
    expect(parsed.totalHands).toBe(212);
    expect((parsed.stats as { hands: number }).hands).toBe(32);
    expect(parsed.sessionShift).toContain("本场比平时明显更松");
    // The recent hands blob still terminates the JSON payload.
    expect(input).toMatch(/recentHands":"hand1:[^"]*"\}$/);
    expect(input).not.toMatch(/[2-9TJQKA][hdcs]\b/);
    expect(input).not.toMatch(/hearts|clubs|diamonds|spades/);
  });

  it("prefers the fresher session note over the baseline note as previousNote", () => {
    const profile = makeProfile({
      stats: statsWith({ hands: 5, vpipHands: 2 }),
      note: "本场新鲜评语",
      longTermBaseline: {
        stats: statsWith({ hands: 20, vpipHands: 5 }),
        totalHandsPlayed: 20,
        note: "长期旧评语",
      },
    });
    const parsed = JSON.parse(
      buildSummaryInput(profile, [handRecord("u1", 1)]),
    ) as Record<string, unknown>;
    expect(parsed.previousNote).toBe("本场新鲜评语");
  });

  function player(overrides: Partial<PlayerState>): PlayerState {
    return {
      userId: "u1",
      username: "AI_XiaoZhi",
      seatIndex: 0,
      chips: 148,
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
      ...overrides,
    };
  }

  function state(): GameState {
    const card = (rank: Card["rank"], suit: Card["suit"]): Card => ({
      rank,
      suit,
    });
    return {
      phase: "flop",
      communityCards: [card("Q", "spades"), card("7", "diamonds"), card("2", "clubs")],
      pot: 9,
      sidePots: [],
      players: [
        player({
          userId: "ai1",
          username: "AI_XiaoZhi",
          cards: [card("A", "hearts"), card("K", "diamonds")],
        }),
        player({
          userId: "u2",
          username: "human2",
          seatIndex: 1,
          bet: 4,
        }),
      ],
      currentPlayerIndex: 0,
      dealerIndex: 0,
      smallBlind: 1,
      bigBlind: 2,
      currentBet: 4,
      minRaise: 4,
      handNumber: 1,
      actionLog: [],
      pledgedItems: [],
    };
  }

  const shiftedProfile: ProfileView = {
    userId: "u2",
    username: "human2",
    isAi: false,
    hands: 32,
    sessionHands: 12,
    totalHands: 212,
    ready: true,
    stats: {
      hands: 32,
      vpip: 55,
      pfr: 20,
      threeBet: 10,
      af: 2,
      foldToRaise: 40,
      foldToCbet: 50,
      wtsd: 30,
    },
    note: "长期紧凶，本场偏松",
    sessionShift: "本场比平时明显更松(VPIP 25%→100%)",
  };

  it("passes sessionShift through opponentProfiles, facingBetFrom and guidance", () => {
    const ctx = buildDecisionContext(state(), "ai1", [shiftedProfile]) as {
      opponentProfileGuidance: string;
      opponentProfiles: { name: string; sessionShift?: string }[];
      facingBetFrom?: { name: string; sessionShift?: string };
    };
    expect(ctx.opponentProfileGuidance).toContain("sessionShift");
    expect(ctx.opponentProfiles[0].sessionShift).toBe(
      shiftedProfile.sessionShift,
    );
    expect(ctx.facingBetFrom?.name).toBe("human2");
    expect(ctx.facingBetFrom?.sessionShift).toBe(shiftedProfile.sessionShift);
  });

  it("omits sessionShift when the profile has no detectable shift", () => {
    const calm: ProfileView = {
      ...shiftedProfile,
      sessionShift: undefined,
    };
    const ctx = buildDecisionContext(state(), "ai1", [calm]) as {
      opponentProfiles: Record<string, unknown>[];
      facingBetFrom?: Record<string, unknown>;
    };
    expect(ctx.opponentProfiles[0]).not.toHaveProperty("sessionShift");
    expect(ctx.facingBetFrom).not.toHaveProperty("sessionShift");
  });
});
