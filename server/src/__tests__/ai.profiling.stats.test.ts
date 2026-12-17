import { describe, it, expect } from "vitest";
import type { StructuredAction } from "../poker/types.js";
import { buildHandRecord } from "../ai/profiling/handRecord.js";
import {
  applyHandToStats,
  computeRates,
  createStats,
} from "../ai/profiling/stats.js";
import type { HandRecord } from "../ai/profiling/types.js";

function action(
  street: StructuredAction["street"],
  userId: string,
  act: StructuredAction["action"],
  amount = 0,
): StructuredAction {
  return { street, userId, action: act, amount };
}

function record(
  actions: StructuredAction[],
  extra?: Partial<HandRecord>,
): HandRecord {
  return {
    actions,
    winners: extra?.winners ?? [{ userId: "u1", amount: 6 }],
    showdownParticipantIds: extra?.showdownParticipantIds ?? [],
    revealedHandNames: extra?.revealedHandNames ?? {},
    handNumber: extra?.handNumber ?? 1,
  };
}

describe("buildHandRecord", () => {
  it("copies history and derives showdown participants from result", () => {
    const history = [action("preflop", "u1", "blind", 1)];
    const rec = buildHandRecord(
      history,
      {
        winners: [{ userId: "u2", amount: 10 }],
        refunds: [],
        showdownCards: {
          u1: [{ suit: "hearts", rank: "A" }],
          u2: [{ suit: "clubs", rank: "K" }],
        },
        handNames: { u1: "高牌 A", u2: "一对 K" },
        reason: "showdown",
      },
      7,
    );
    expect(rec.actions).toEqual(history);
    expect(rec.actions).not.toBe(history);
    expect(rec.winners).toEqual([{ userId: "u2", amount: 10 }]);
    expect(rec.showdownParticipantIds.sort()).toEqual(["u1", "u2"]);
    expect(rec.revealedHandNames).toEqual({ u1: "高牌 A", u2: "一对 K" });
    expect(rec.handNumber).toBe(7);
    // Hand names only; raw card faces never enter the profile record.
    expect(JSON.stringify(rec)).not.toMatch(/[2-9TJQKA][hdcs]\b/);
    expect(JSON.stringify(rec)).not.toMatch(/hearts|clubs|diamonds|spades/);
  });

  it("leaves revealedHandNames empty on a fold win", () => {
    const rec = buildHandRecord(
      [action("preflop", "u1", "blind", 1)],
      {
        winners: [{ userId: "u1", amount: 3 }],
        refunds: [],
        showdownCards: {},
        handNames: {},
        reason: "fold",
      },
      1,
    );
    expect(rec.revealedHandNames).toEqual({});
  });
});

describe("applyHandToStats", () => {
  it("ignores users who did not participate", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([action("preflop", "u1", "blind", 1)]),
      "u9",
    );
    expect(stats.hands).toBe(0);
  });

  it("blinds alone are not VPIP; BB check is not VPIP", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([
        action("preflop", "u1", "blind", 1),
        action("preflop", "u2", "blind", 2),
        action("preflop", "u1", "check"),
      ]),
      "u2",
    );
    expect(stats.hands).toBe(1);
    expect(computeRates(stats).vpip).toBe(0);
  });

  it("counts a preflop call as VPIP but not PFR", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([
        action("preflop", "u2", "blind", 2),
        action("preflop", "u1", "call", 2),
      ]),
      "u1",
    );
    const rates = computeRates(stats);
    expect(rates.vpip).toBe(100);
    expect(rates.pfr).toBe(0);
  });

  it("counts an unopposed preflop raise as PFR but not 3-bet", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([
        action("preflop", "u2", "blind", 2),
        action("preflop", "u1", "raise", 5),
      ]),
      "u1",
    );
    const rates = computeRates(stats);
    expect(rates.pfr).toBe(100);
    expect(rates.threeBet).toBeNull(); // never had a 3-bet opportunity
  });

  it("counts a re-raise facing a raise as 3-bet", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([
        action("preflop", "u1", "raise", 5),
        action("preflop", "u2", "raise", 12),
      ]),
      "u2",
    );
    const rates = computeRates(stats);
    expect(rates.threeBet).toBe(100);
  });

  it("folding to a raise counts foldToRaise; calling does not fold", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([
        action("preflop", "u1", "raise", 5),
        action("preflop", "u2", "fold"),
      ]),
      "u2",
    );
    applyHandToStats(
      stats,
      record([
        action("preflop", "u1", "raise", 5),
        action("preflop", "u2", "call", 5),
      ]),
      "u2",
    );
    expect(computeRates(stats).foldToRaise).toBe(50);
  });

  it("a later check after responding to a raise is not a new fold-to-raise opportunity", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([
        action("preflop", "u1", "raise", 5),
        action("preflop", "u2", "call", 5),
        action("flop", "u2", "check"),
        action("flop", "u1", "check"),
      ]),
      "u2",
    );
    expect(stats.foldToRaiseOpps).toBe(1);
  });

  it("a new raise reopens facing-raise state for players who already responded", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([
        action("preflop", "u1", "raise", 5),
        action("preflop", "u2", "call", 5),
        action("preflop", "u3", "raise", 15),
        action("preflop", "u2", "fold"),
      ]),
      "u2",
    );
    expect(stats.foldToRaiseOpps).toBe(2);
    expect(stats.foldToRaiseFolds).toBe(1);
  });

  it("computes postflop aggression factor; null when never calling postflop", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([
        action("flop", "u1", "raise", 10),
        action("flop", "u2", "call", 10),
        action("turn", "u1", "raise", 20),
        action("turn", "u2", "call", 20),
      ]),
      "u1",
    );
    expect(computeRates(stats).af).toBeNull();

    const stats2 = createStats();
    applyHandToStats(
      stats2,
      record([
        action("flop", "u1", "raise", 10),
        action("flop", "u2", "call", 10),
        action("turn", "u1", "check"),
        action("turn", "u2", "raise", 20),
        action("turn", "u1", "call", 20),
      ]),
      "u1",
    );
    // u1: postflop aggressive=1 (flop raise), calls=1 (turn call) → AF 1
    expect(computeRates(stats2).af).toBe(1);
  });

  it("counts WTSD against saw-flop hands only (preflop folds do not dilute)", () => {
    const stats = createStats();
    // Hand 1: sees flop and reaches showdown.
    applyHandToStats(
      stats,
      record(
        [
          action("preflop", "u1", "call", 2),
          action("flop", "u1", "check"),
          action("flop", "u2", "check"),
        ],
        { showdownParticipantIds: ["u1", "u2"] },
      ),
      "u1",
    );
    // Hand 2: sees flop but folds to a bet (no showdown).
    applyHandToStats(
      stats,
      record([
        action("preflop", "u1", "call", 2),
        action("flop", "u1", "fold"),
      ]),
      "u1",
    );
    // Hand 3: preflop fold — never sees the flop, must not dilute WTSD.
    applyHandToStats(stats, record([action("preflop", "u1", "fold")]), "u1");
    expect(stats.sawFlopHands).toBe(2);
    expect(stats.showdownHands).toBe(1);
    expect(computeRates(stats).wtsd).toBe(50);
  });

  it("counts a fold to the flop c-bet as foldToCbet", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([
        action("preflop", "u1", "raise", 5),
        action("preflop", "u2", "call", 5),
        action("flop", "u1", "raise", 8),
        action("flop", "u2", "fold"),
      ]),
      "u2",
    );
    expect(stats.foldToCbetOpps).toBe(1);
    expect(stats.foldToCbetFolds).toBe(1);
    expect(computeRates(stats).foldToCbet).toBe(100);
  });

  it("calling the flop c-bet is an opportunity but not a fold", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([
        action("preflop", "u1", "raise", 5),
        action("preflop", "u2", "call", 5),
        action("flop", "u1", "raise", 8),
        action("flop", "u2", "call", 8),
      ]),
      "u2",
    );
    expect(stats.foldToCbetOpps).toBe(1);
    expect(stats.foldToCbetFolds).toBe(0);
    expect(computeRates(stats).foldToCbet).toBe(0);
  });

  it("the c-bettor himself has no fold-to-c-bet opportunity", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([
        action("preflop", "u1", "raise", 5),
        action("preflop", "u2", "call", 5),
        action("flop", "u1", "raise", 8),
        action("flop", "u2", "fold"),
      ]),
      "u1",
    );
    expect(stats.foldToCbetOpps).toBe(0);
  });

  it("turn and river bets are not c-bets", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([
        action("preflop", "u1", "raise", 5),
        action("preflop", "u2", "call", 5),
        action("flop", "u1", "check"),
        action("flop", "u2", "check"),
        action("turn", "u1", "raise", 10),
        action("turn", "u2", "fold"),
        action("river", "u1", "raise", 10),
      ]),
      "u2",
    );
    expect(stats.foldToCbetOpps).toBe(0);
    expect(computeRates(stats).foldToCbet).toBeNull();
  });

  it("only the first flop response counts; later barrels do not reopen", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([
        action("preflop", "u1", "raise", 5),
        action("preflop", "u2", "call", 5),
        action("flop", "u1", "raise", 8),
        action("flop", "u2", "call", 8),
        action("turn", "u1", "raise", 20),
        action("turn", "u2", "fold"),
      ]),
      "u2",
    );
    expect(stats.foldToCbetOpps).toBe(1);
    expect(stats.foldToCbetFolds).toBe(0);
  });

  it("a checked-around flop followed by a late flop bet still counts", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([
        action("preflop", "u1", "raise", 5),
        action("preflop", "u2", "call", 5),
        action("flop", "u2", "check"),
        action("flop", "u1", "raise", 8),
        action("flop", "u2", "fold"),
      ]),
      "u2",
    );
    expect(stats.foldToCbetOpps).toBe(1);
    expect(stats.foldToCbetFolds).toBe(1);
  });

  it("a non-preflop-aggressor donk bet is not a c-bet and creates no foldToCbet", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([
        action("preflop", "u1", "raise", 5),
        action("preflop", "u2", "call", 5),
        action("flop", "u2", "raise", 8),
        action("flop", "u1", "fold"),
      ]),
      "u1",
    );
    expect(stats.foldToCbetOpps).toBe(0);
    expect(computeRates(stats).foldToCbet).toBeNull();
  });

  it("a raise over a donk bet is not retroactively counted as a c-bet", () => {
    const stats = createStats();
    applyHandToStats(
      stats,
      record([
        action("preflop", "u1", "raise", 5),
        action("preflop", "u2", "call", 5),
        action("flop", "u2", "raise", 8),
        action("flop", "u1", "raise", 24),
        action("flop", "u2", "fold"),
      ]),
      "u2",
    );
    expect(stats.foldToCbetOpps).toBe(0);
    expect(computeRates(stats).foldToCbet).toBeNull();
  });
});
