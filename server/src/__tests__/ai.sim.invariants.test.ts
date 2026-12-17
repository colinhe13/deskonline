import { describe, it, expect } from "vitest";
import { runOfflineAiSimulation } from "../ai/simulator.js";

describe("offline AI simulation invariants", () => {
  it("runs 40 mock hands with zero illegal actions, zero free-check folds and persona differentiation", async () => {
    const report = await runOfflineAiSimulation({
      hands: 40,
      seed: 42,
      mode: "mock",
    });

    expect(report.handsPlayed).toBe(40);
    expect(report.illegalActionCount).toBe(0);
    expect(report.totalFreeCheckFolds).toBe(0);
    expect(report.seats).toHaveLength(4);

    for (const seat of report.seats) {
      expect(seat.hands).toBe(40);
      expect(seat.freeCheckFolds).toBe(0);
      expect(seat.tableTalks).toBeGreaterThanOrEqual(0);
      expect(seat.moodTriggers).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(seat.netBB)).toBe(true);
    }

    const bySlug = Object.fromEntries(
      report.seats.map((s) => [s.personaSlug, s]),
    );
    const tag = bySlug["tight-aggressive"];
    const maniac = bySlug["maniac"];
    expect(typeof tag.vpip).toBe("number");
    expect(typeof maniac.vpip).toBe("number");
    expect(maniac.vpip!).toBeGreaterThan(tag.vpip!);

    // AI fold winners do not reveal 100% of the time: once a seat has 5+
    // fold wins, reveals must stay strictly below fold wins.
    for (const seat of report.seats) {
      expect(seat.foldWinReveals).toBeLessThanOrEqual(seat.foldWins);
      if (seat.foldWins >= 5) {
        expect(seat.foldWinReveals).toBeLessThan(seat.foldWins);
      }
    }

    // Anti-spam: at most one line every MIN_HAND_GAP (3) hands.
    const totalTalks = report.seats.reduce(
      (sum, seat) => sum + seat.tableTalks,
      0,
    );
    expect(totalTalks).toBeLessThanOrEqual(Math.ceil(40 / 3) + 1);
  }, 15000);
});
