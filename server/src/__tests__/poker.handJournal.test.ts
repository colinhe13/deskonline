import { randomUUID } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import { prisma } from "../db/client.js";
import { PokerEngine } from "../poker/engine.js";
import { HandJournal } from "../poker/handJournal.js";

function deal(journal: HandJournal, stacks = [100, 100]) {
  const engine = new PokerEngine(
    stacks.map((chips, i) => ({
      userId: String(i),
      username: "PRIVATE_NAME_" + i,
      seatIndex: i,
      chips,
      isAi: i === 1,
    })),
    1,
    2,
    0,
    () => {},
    1,
    journal,
  );
  engine.startHand();
  return engine;
}

describe("private hand journal", () => {
  it("captures only accepted actions, including short calls, refunds and showdown with no private data", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const journal = new HandJournal("id", "room", save);
    const game = deal(journal, [100, 10]);
    await journal.flush();
    expect(save.mock.calls[0][0]).toMatchObject({
      status: "playing",
      actions: [
        { source: "blind", potBefore: 0 },
        { source: "blind", potBefore: 1 },
      ],
    });
    expect(game.handleAction("1", "check")).toBe(false);
    expect(game.handleAction("0", "allin", 99)).toBe(true);
    expect(game.handleAction("1", "allin", 8, { source: "ai" })).toBe(true);
    game.destroy();
    await journal.flush();
    const row = save.mock.calls.at(-1)![0];
    expect(row.status).toBe("settled");
    expect(row.seats.map((s: { chips: number }) => s.chips)).toEqual([100, 10]);
    expect(row.board).toHaveLength(5);
    expect(row.actions).toHaveLength(4);
    expect(row.actions[3]).toMatchObject({
      seq: 4,
      source: "ai",
      action: "allin",
      effective: "call",
      amount: 8,
      streetTotal: 10,
      potBefore: 102,
      toCall: 98,
    });
    expect(row.result).toMatchObject({
      reason: "showdown",
      refunds: [{ userId: "0", amount: 90 }],
    });
    expect(JSON.stringify(row)).not.toMatch(
      /PRIVATE_NAME|username|cards|handNames|actionLog/i,
    );
  });

  it("keeps pledge value and effective action, forced folds and voluntary reveal without item or card details", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const journal = new HandJournal("id", "room", save);
    const game = deal(journal, [100, 100, 100]);
    expect(
      game.handlePledge("0", [
        {
          instanceId: "SECRET",
          itemId: "SECRET",
          name: "SECRET",
          slot: "hat",
          icon: "",
          value: 10,
        },
      ]),
    ).toBe(true);
    expect(game.foldPlayer("2")).toBe(true);
    expect(
      game.handleAction("1", "fold", undefined, { source: "disconnect" }),
    ).toBe(true);
    expect(game.revealCards("0")).toBe(true);
    await journal.flush();
    const row = save.mock.calls.at(-1)![0];
    expect(row.actions.slice(2)).toMatchObject([
      {
        source: "player",
        action: "pledge",
        effective: "raise",
        pledged: 10,
        amount: 10,
      },
      { source: "leave", action: "fold" },
      { source: "disconnect", action: "fold" },
    ]);
    expect(row.result).toMatchObject({
      reason: "fold",
      voluntaryReveals: ["0"],
    });
    expect(JSON.stringify(row)).not.toMatch(/SECRET|PRIVATE_NAME|cards/i);
  });

  it("coalesces a void with pending updates and retries a transient failure in order", async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error())
      .mockResolvedValue(undefined);
    const journal = new HandJournal("id", "room", save);
    const game = deal(journal);
    await Promise.resolve();
    game.handleAction("0", "call");
    game.destroy();
    await journal.flush();
    expect(save.mock.calls.map(([row]) => row.status)).toEqual([
      "playing",
      "void",
    ]);
    expect(save.mock.calls[1][0].actions).toHaveLength(3);
  });

  it("persists both blinds even for an immediate showdown", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const journal = new HandJournal("id", "room", save);
    deal(journal, [1, 2]);
    await journal.flush();
    expect(save.mock.calls[0][0]).toMatchObject({
      status: "settled",
      actions: [{ action: "blind" }, { action: "blind" }],
      seats: [{ chips: 1 }, { chips: 2 }],
    });
  });

  it.runIf(!!process.env.DATABASE_URL)(
    "round-trips a single deal across streets through PostgreSQL",
    async () => {
      const id = randomUUID();
      const journal = new HandJournal(id, "test-room");
      try {
        const game = deal(journal);
        await journal.flush();
        const first = await prisma.pokerHand.findUniqueOrThrow({
          where: { id },
        });
        expect(first.status).toBe("playing");
        game.handleAction("0", "call");
        game.handleAction("1", "check", undefined, { source: "ai" });
        await journal.flush();
        const flop = await prisma.pokerHand.findUniqueOrThrow({
          where: { id },
        });
        expect(flop.board).toHaveLength(3);
        game.handleAction("1", "raise", 5, { source: "ai" });
        game.handleAction("0", "fold");
        await journal.flush();
        const last = await prisma.pokerHand.findFirstOrThrow({
          where: { id, userIds: { has: "1" } },
        });
        expect(last.status).toBe("settled");
        expect(last.actions).toHaveLength(6);
        expect(last.actions).toMatchObject(game.getState().publicActions!);
        expect(last.result).toMatchObject({
          reason: "fold",
          winners: [{ userId: "1", amount: 9 }],
        });
      } finally {
        await prisma.pokerHand.deleteMany({ where: { id } });
      }
    },
  );
});
