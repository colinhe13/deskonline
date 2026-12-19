import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";

vi.mock("../db/client.js", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    aiPersona: {
      upsert: vi.fn(),
    },
  },
}));

vi.mock("bcryptjs", () => ({
  default: {
    hash: vi.fn().mockResolvedValue("$2a$12$hashedpassword"),
  },
}));

import { prisma } from "../db/client.js";
import {
  PERSONA_SEEDS,
  ensureAiPersonas,
  personaForAccount,
  personaPreference,
  personaForPoolIndex,
  personaViewBySlug,
  personaOfUser,
  bindUserPersona,
  resetPersonasForTests,
} from "../ai/personas.js";
import {
  ensureAiAccounts,
  listAiAccounts,
  resetAiStateForTests,
} from "../ai/accounts.js";
import { config } from "../config.js";

const ORIGINAL_AI_ACCOUNTS = config.aiAccounts;
const TEST_AI_ACCOUNTS = "AI_XiaoZhi,AI_LaoWang,AI_XiaoMei,AI_AQiang";

const EXPECTED_SLUGS = [
  "tight-aggressive",
  "loose-aggressive",
  "calling-station",
  "maniac",
  "nit-rock",
  "balanced",
];

describe("PERSONA_SEEDS", () => {
  it("distinguishes close opening, betting and response decisions across the six personas", () => {
    for (const [preflop, facing] of [
      [true, false],
      [false, false],
      [false, true],
    ]) {
      const styles = PERSONA_SEEDS.map((p) =>
        personaPreference(p.slug, preflop, facing),
      );
      expect(styles.every(Boolean)).toBe(true);
      expect(new Set(styles).size).toBe(6);
    }
  });

  it("defines the six reviewed personas with unique slugs", () => {
    expect(PERSONA_SEEDS.map((s) => s.slug)).toEqual(EXPECTED_SLUGS);
    expect(new Set(PERSONA_SEEDS.map((s) => s.slug)).size).toBe(6);
  });

  it.each(["tight-aggressive", "nit-rock"])(
    "keeps %s price-sensitive without forcing committed calls",
    (slug) => {
      const seed = PERSONA_SEEDS.find((s) => s.slug === slug)!;
      expect(seed.promptSection).toContain("可实现权益足够");
      expect(seed.promptSection).toContain("不因套池强行跟注");
    },
  );

  it("caps maniac aggression with a 3-bet restraint clause", () => {
    const maniac = PERSONA_SEEDS.find((s) => s.slug === "maniac")!;
    expect(maniac.promptSection).toContain("3-bet 频率控制在约 35% 以内");
    expect(maniac.promptSection).toContain("面对 4-bet 不用纯空气牌继续加注");
  });

  it("keeps temperature and bluffHintRate within sane bounds", () => {
    for (const seed of PERSONA_SEEDS) {
      expect(seed.temperature).toBeGreaterThan(0);
      expect(seed.temperature).toBeLessThanOrEqual(1.2);
      expect(seed.bluffHintRate).toBeGreaterThanOrEqual(0);
      expect(seed.bluffHintRate).toBeLessThanOrEqual(1);
      expect(seed.promptSection.length).toBeGreaterThan(50);
      expect(seed.displayName.length).toBeGreaterThan(0);
      expect(seed.styleLabel.length).toBeGreaterThan(0);
    }
  });

  it("gives aggressive personas strictly more bluff hints than passive ones", () => {
    const bySlug = Object.fromEntries(PERSONA_SEEDS.map((s) => [s.slug, s]));
    expect(bySlug["maniac"].bluffHintRate).toBeGreaterThan(
      bySlug["loose-aggressive"].bluffHintRate,
    );
    expect(bySlug["loose-aggressive"].bluffHintRate).toBeGreaterThan(
      bySlug["balanced"].bluffHintRate,
    );
    expect(bySlug["balanced"].bluffHintRate).toBeGreaterThan(
      bySlug["tight-aggressive"].bluffHintRate,
    );
    expect(bySlug["nit-rock"].bluffHintRate).toBeLessThan(0.05);
    expect(bySlug["calling-station"].bluffHintRate).toBeLessThan(0.1);
  });

  it("cycles seeds when the account pool is larger than six", () => {
    expect(personaForPoolIndex(0).slug).toBe("tight-aggressive");
    expect(personaForPoolIndex(5).slug).toBe("balanced");
    expect(personaForPoolIndex(6).slug).toBe("tight-aggressive");
    expect(personaForPoolIndex(7).slug).toBe("loose-aggressive");
  });

  it("keeps reviewed account identities on their intended personas", () => {
    expect(personaForAccount("AI_XiaoZhi", 0).slug).toBe("tight-aggressive");
    expect(personaForAccount("AI_LaoWang", 1).slug).toBe("loose-aggressive");
    expect(personaForAccount("AI_XiaoMei", 2).slug).toBe("maniac");
    expect(personaForAccount("AI_AQiang", 3).slug).toBe("balanced");
  });
});

describe("ensureAiPersonas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPersonasForTests();
    vi.mocked(prisma.aiPersona.upsert).mockImplementation(
      async (args: { create: Record<string, unknown> }) =>
        ({ id: `p-${args.create.slug}`, ...args.create }) as never,
    );
  });

  it("upserts every seed by slug, refreshing only textual seeds", async () => {
    const map = await ensureAiPersonas();
    expect(prisma.aiPersona.upsert).toHaveBeenCalledTimes(6);
    expect(map.size).toBe(6);
    for (const call of vi.mocked(prisma.aiPersona.upsert).mock.calls) {
      const args = call[0] as {
        where: { slug: string };
        update: Record<string, unknown>;
        create: Record<string, unknown>;
      };
      // Textual seeds refresh on redeploy...
      expect(args.update).toHaveProperty("promptSection");
      expect(args.update).toHaveProperty("displayName");
      expect(args.update).toHaveProperty("styleLabel");
      // ...but numeric values are never overwritten, so evolution results
      // and manual SQL tweaks survive restarts.
      expect(args.update).not.toHaveProperty("temperature");
      expect(args.update).not.toHaveProperty("bluffHintRate");
      expect(args.update).not.toHaveProperty("evolvedBluffHintRate");
      expect(args.update).not.toHaveProperty("evolvedTemperature");
      expect(args.update).not.toHaveProperty("evolvedAt");
      // Numeric seeds are only written at creation.
      expect(args.create).toHaveProperty("temperature");
      expect(args.create).toHaveProperty("bluffHintRate");
      expect(personaViewBySlug(args.where.slug)?.id).toBe(
        `p-${args.where.slug}`,
      );
    }
  });

  it("exposes effective values with evolved override and seed anchors", async () => {
    vi.mocked(prisma.aiPersona.upsert).mockImplementation(
      async (args: { create: Record<string, unknown> }) => {
        const created = { id: `p-${args.create.slug}`, ...args.create };
        if (args.create.slug === "maniac") {
          return {
            ...created,
            evolvedBluffHintRate: 0.33,
            evolvedTemperature: null,
            evolvedAt: new Date("2026-08-06T00:00:00Z"),
          } as never;
        }
        return created as never;
      },
    );
    const map = await ensureAiPersonas();
    const view = map.get("maniac");
    expect(view?.bluffHintRate).toBeCloseTo(0.33, 10);
    expect(view?.seedBluffHintRate).toBeCloseTo(0.4, 10);
    expect(view?.temperature).toBe(1.0);
    expect(view?.seedTemperature).toBe(1.0);
    expect(view?.evolvedAt).toEqual(new Date("2026-08-06T00:00:00Z"));
  });
});

describe("personaOfUser", () => {
  beforeEach(() => resetPersonasForTests());

  it("returns null before any binding", () => {
    expect(personaOfUser("nobody")).toBeNull();
  });

  it("returns the bound persona after bindUserPersona", () => {
    const view = {
      id: "p1",
      slug: "maniac",
      displayName: "疯狂型",
      styleLabel: "MANIAC",
      promptSection: "text",
      temperature: 1.0,
      bluffHintRate: 0.4,
      seedTemperature: 1.0,
      seedBluffHintRate: 0.4,
      evolvedAt: null,
    };
    bindUserPersona("u1", view);
    expect(personaOfUser("u1")).toEqual(view);
  });
});

describe("ensureAiAccounts persona binding", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    config.aiAccounts = TEST_AI_ACCOUNTS;
    resetPersonasForTests();
    resetAiStateForTests();
    vi.mocked(prisma.aiPersona.upsert).mockImplementation(
      async (args: { create: Record<string, unknown> }) =>
        ({ id: `p-${args.create.slug}`, ...args.create }) as never,
    );
  });

  it("assigns personas by stable account identity when creating accounts", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.user.create).mockImplementation(
      async (args: { data: { username: string; personaId: string | null } }) =>
        ({
          id: `ai-${args.data.username}`,
          username: args.data.username,
        }) as never,
    );
    await ensureAiAccounts();
    const created = vi
      .mocked(prisma.user.create)
      .mock.calls.map(
        (c) => (c[0] as { data: { username: string; personaId: string } }).data,
      );
    expect(created[0]).toMatchObject({
      username: "AI_XiaoZhi",
      personaId: "p-tight-aggressive",
    });
    expect(created[1]).toMatchObject({
      username: "AI_LaoWang",
      personaId: "p-loose-aggressive",
    });
    expect(created[2]).toMatchObject({
      username: "AI_XiaoMei",
      personaId: "p-maniac",
    });
    expect(created[3]).toMatchObject({
      username: "AI_AQiang",
      personaId: "p-balanced",
    });
    expect(personaOfUser("ai-AI_XiaoZhi")?.slug).toBe("tight-aggressive");
  });

  it("filters retired accounts even when an old environment lists them", async () => {
    config.aiAccounts =
      "AI_XiaoZhi,AI_LaoWang,AI_XiaoMei,AI_AQiang,AI_MeiLing,AI_DaLiu";
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.user.create).mockImplementation(
      async (args: { data: { username: string } }) =>
        ({
          id: `ai-${args.data.username}`,
          username: args.data.username,
        }) as never,
    );

    await ensureAiAccounts();

    expect(listAiAccounts().map((account) => account.username)).toEqual(
      TEST_AI_ACCOUNTS.split(","),
    );
    expect(prisma.user.create).not.toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ username: "AI_MeiLing" }),
      }),
    );
    expect(prisma.user.create).not.toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ username: "AI_DaLiu" }),
      }),
    );
  });

  it("backfills personaId for existing AI accounts without one", async () => {
    vi.mocked(prisma.user.findUnique).mockImplementation(
      async (args: { where: { username: string } }) =>
        ({
          id: `existing-${args.where.username}`,
          username: args.where.username,
          isAi: true,
          personaId: null,
        }) as never,
    );
    await ensureAiAccounts();
    const updates = vi
      .mocked(prisma.user.update)
      .mock.calls.map((c) => (c[0] as { data: { personaId?: string } }).data);
    expect(updates.length).toBe(4);
    expect(updates[0]).toMatchObject({ personaId: "p-tight-aggressive" });
  });

  it("tops up legacy AI accounts below the high-stakes minimum buy-in", async () => {
    vi.mocked(prisma.user.findUnique).mockImplementation(
      async (args: { where: { username: string } }) =>
        ({
          id: `existing-${args.where.username}`,
          username: args.where.username,
          isAi: true,
          personaId: "p-custom",
          points: 10_000,
        }) as never,
    );
    await ensureAiAccounts();
    const updates = vi
      .mocked(prisma.user.update)
      .mock.calls.map((c) => (c[0] as { data: Record<string, unknown> }).data);
    expect(updates.length).toBe(TEST_AI_ACCOUNTS.split(",").length);
    for (const data of updates) {
      expect(data).toMatchObject({ isAi: true, points: 5_000_000 });
      expect(data).not.toHaveProperty("personaId");
    }
  });

  it("never overwrites an existing personaId", async () => {
    vi.mocked(prisma.user.findUnique).mockImplementation(
      async (args: { where: { username: string } }) =>
        ({
          id: `existing-${args.where.username}`,
          username: args.where.username,
          isAi: true,
          personaId: "p-custom",
        }) as never,
    );
    await ensureAiAccounts();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});

afterAll(() => {
  config.aiAccounts = ORIGINAL_AI_ACCOUNTS;
});
