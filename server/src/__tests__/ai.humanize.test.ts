import { describe, it, expect, afterEach } from "vitest";
import {
  computeThinkDelayMs,
  type ThinkDelayInput,
} from "../ai/humanize/timing.js";
import {
  aiRevealProbability,
  shouldAiRevealOnFoldWin,
} from "../ai/humanize/reveal.js";
import {
  MoodStore,
  type AiMoodView,
} from "../ai/humanize/mood.js";
import {
  MIN_HAND_GAP,
  MIN_TIME_GAP_MS,
  TableTalkManager,
  tableTalkProbability,
  type TableTalkEvent,
} from "../ai/humanize/tableTalk.js";
import { buildDecisionContext, buildSystemPrompt } from "../ai/prompt.js";
import { PERSONA_SEEDS } from "../ai/personas.js";
import { personaNoteBySlug } from "../ai/profiling/aiNote.js";
import type { GameState, PlayerState } from "../poker/types.js";

// ---------------------------------------------------------------------------
// Task 3.1: computeThinkDelayMs
// ---------------------------------------------------------------------------

describe("computeThinkDelayMs", () => {
  function input(overrides: Partial<ThinkDelayInput> = {}): ThinkDelayInput {
    return {
      phase: "flop",
      action: "call",
      toCall: 2,
      pot: 8,
      chips: 100,
      bigBlind: 2,
      strengthTier: "medium",
      personaSlug: "balanced",
      elapsedMs: 0,
      ...overrides,
    };
  }

  it("is fast on obvious preflop air folds and preflop free checks", () => {
    const foldAir = input({
      phase: "preflop",
      action: "fold",
      strengthTier: "air",
      toCall: 2,
      pot: 3,
    });
    expect(computeThinkDelayMs(foldAir, () => 0)).toBe(650);
    expect(computeThinkDelayMs(foldAir, () => 0.9999)).toBe(1350);

    const freeCheck = input({
      phase: "preflop",
      action: "check",
      strengthTier: "weak",
      toCall: 0,
      pot: 4,
    });
    expect(computeThinkDelayMs(freeCheck, () => 0)).toBe(650);
    expect(computeThinkDelayMs(freeCheck, () => 0.5)).toBe(1000);
  });

  it("takes longer on high-tension spots: allin, river big bet, huge pot, postflop bluff", () => {
    // allin
    expect(
      computeThinkDelayMs(
        input({ action: "allin", phase: "flop", pot: 8, toCall: 4 }),
        () => 0,
      ),
    ).toBe(2200);
    expect(
      computeThinkDelayMs(
        input({ action: "allin", phase: "flop", pot: 8, toCall: 4 }),
        () => 0.9999,
      ),
    ).toBe(4400);

    // river facing a large bet: toCall >= max(bb*2, pot*0.4)
    const riverBig = input({
      phase: "river",
      action: "call",
      toCall: 20,
      pot: 40,
      strengthTier: "medium",
    });
    expect(computeThinkDelayMs(riverBig, () => 0.5)).toBe(3300);
    // small river bet stays in the normal band
    const riverSmall = input({
      phase: "river",
      action: "call",
      toCall: 2,
      pot: 40,
      strengthTier: "medium",
    });
    expect(computeThinkDelayMs(riverSmall, () => 0)).toBe(1100);

    // big pot with a live bet: pot >= 25bb
    const hugePot = input({
      phase: "turn",
      action: "call",
      toCall: 4,
      pot: 50,
    });
    expect(computeThinkDelayMs(hugePot, () => 0)).toBe(2200);
    // huge pot but no bet to call is not high tension
    const hugePotCheck = input({
      phase: "turn",
      action: "check",
      toCall: 0,
      pot: 50,
    });
    expect(computeThinkDelayMs(hugePotCheck, () => 0)).toBe(1100);

    // postflop raise with air/weak hand (bluff pause)
    for (const tier of ["air", "weak"] as const) {
      const bluff = input({
        phase: "flop",
        action: "raise",
        strengthTier: tier,
        pot: 8,
        toCall: 0,
      });
      expect(computeThinkDelayMs(bluff, () => 0)).toBe(2200);
    }
    // value raise uses the regular band
    const valueRaise = input({
      phase: "flop",
      action: "raise",
      strengthTier: "strong",
      pot: 8,
      toCall: 0,
    });
    expect(computeThinkDelayMs(valueRaise, () => 0)).toBe(1100);
    // preflop raise with air is not a postflop bluff pause
    const preflopRaise = input({
      phase: "preflop",
      action: "raise",
      strengthTier: "air",
      toCall: 0,
      pot: 3,
    });
    expect(computeThinkDelayMs(preflopRaise, () => 0)).toBe(1100);
  });

  it("applies persona pace multipliers", () => {
    const regular = input({ phase: "flop", action: "call", toCall: 2, pot: 8 });
    // rng = 0.5 → raw base 1100 + 0.5 * 1200 = 1700
    expect(computeThinkDelayMs({ ...regular, personaSlug: "balanced" }, () => 0.5)).toBe(1700);
    expect(computeThinkDelayMs({ ...regular, personaSlug: null }, () => 0.5)).toBe(1700);
    expect(computeThinkDelayMs({ ...regular, personaSlug: "maniac" }, () => 0.5)).toBe(1445);
    expect(
      computeThinkDelayMs({ ...regular, personaSlug: "loose-aggressive" }, () => 0.5),
    ).toBe(1615);
    expect(
      computeThinkDelayMs({ ...regular, personaSlug: "nit-rock" }, () => 0.5),
    ).toBe(1955);
    expect(
      computeThinkDelayMs({ ...regular, personaSlug: "tight-aggressive" }, () => 0.5),
    ).toBe(1700);

    // maniac is strictly faster than nit-rock at the same rng
    const maniac = computeThinkDelayMs({ ...regular, personaSlug: "maniac" }, () => 0.7);
    const nit = computeThinkDelayMs({ ...regular, personaSlug: "nit-rock" }, () => 0.7);
    expect(maniac).toBeLessThan(nit);
  });

  it("deducts elapsed LLM time and clamps at zero", () => {
    const obvious = input({
      phase: "preflop",
      action: "fold",
      strengthTier: "air",
      toCall: 2,
      pot: 3,
    });
    // raw target at rng 0 = 650
    expect(computeThinkDelayMs({ ...obvious, elapsedMs: 300 }, () => 0)).toBe(350);
    expect(computeThinkDelayMs({ ...obvious, elapsedMs: 650 }, () => 0)).toBe(0);
    expect(computeThinkDelayMs({ ...obvious, elapsedMs: 5000 }, () => 0)).toBe(0);
    // negative elapsed is treated as zero
    expect(computeThinkDelayMs({ ...obvious, elapsedMs: -500 }, () => 0)).toBe(650);
  });
});

// ---------------------------------------------------------------------------
// Task 3.2: selective reveal
// ---------------------------------------------------------------------------

describe("aiRevealProbability / shouldAiRevealOnFoldWin", () => {
  it("keeps ordinary small-pot fold wins almost always hidden", () => {
    for (const slug of ["maniac", "loose-aggressive", "balanced", "tight-aggressive", "nit-rock"]) {
      const p = aiRevealProbability({
        personaSlug: slug,
        strengthTier: "medium",
        wasBluff: false,
        potBB: 4,
      });
      expect(p).toBeCloseTo(slug === "maniac" ? 0.08 : 0.03, 6);
    }
    expect(
      aiRevealProbability({
        personaSlug: null,
        strengthTier: "weak",
        wasBluff: false,
        potBB: 4,
      }),
    ).toBeCloseTo(0.03, 6);
    // A small-pot bluff or small-pot monster stays in the ordinary bucket.
    expect(
      aiRevealProbability({
        personaSlug: "maniac",
        strengthTier: "air",
        wasBluff: true,
        potBB: 7,
      }),
    ).toBeCloseTo(0.08, 6);
    expect(
      aiRevealProbability({
        personaSlug: "nit-rock",
        strengthTier: "monster",
        wasBluff: false,
        potBB: 9,
      }),
    ).toBeCloseTo(0.03, 6);
  });

  it("raises reveal rates for successful big bluffs by persona", () => {
    const prob = (slug: string | null) =>
      aiRevealProbability({
        personaSlug: slug,
        strengthTier: "air",
        wasBluff: true,
        potBB: 8,
      });
    expect(prob("maniac")).toBeCloseTo(0.4, 6);
    expect(prob("loose-aggressive")).toBeCloseTo(0.25, 6);
    expect(prob("balanced")).toBeCloseTo(0.12, 6);
    expect(prob("tight-aggressive")).toBeCloseTo(0.08, 6);
    expect(prob("nit-rock")).toBeCloseTo(0.05, 6);
    expect(prob("calling-station")).toBeCloseTo(0.05, 6);
    expect(prob(null)).toBeCloseTo(0.05, 6);
    expect(prob("maniac")).toBeGreaterThan(prob("tight-aggressive"));
  });

  it("gives monster-value showcase reveal rates for big pots", () => {
    const prob = (slug: string | null) =>
      aiRevealProbability({
        personaSlug: slug,
        strengthTier: "monster",
        wasBluff: false,
        potBB: 10,
      });
    expect(prob("nit-rock")).toBeCloseTo(0.22, 6);
    expect(prob("tight-aggressive")).toBeCloseTo(0.18, 6);
    expect(prob("balanced")).toBeCloseTo(0.1, 6);
    expect(prob("maniac")).toBeCloseTo(0.08, 6);
    expect(prob(null)).toBeCloseTo(0.08, 6);
  });

  it("rolls against the probability threshold", () => {
    const bigBluffManiac = {
      personaSlug: "maniac",
      strengthTier: "air" as const,
      wasBluff: true,
      potBB: 10,
    };
    expect(shouldAiRevealOnFoldWin(bigBluffManiac, () => 0.399)).toBe(true);
    expect(shouldAiRevealOnFoldWin(bigBluffManiac, () => 0.4)).toBe(false);
    const smallPot = {
      personaSlug: "nit-rock",
      strengthTier: "medium" as const,
      wasBluff: false,
      potBB: 2,
    };
    expect(shouldAiRevealOnFoldWin(smallPot, () => 0.029)).toBe(true);
    expect(shouldAiRevealOnFoldWin(smallPot, () => 0.03)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Task 3.3: MoodStore
// ---------------------------------------------------------------------------

describe("MoodStore", () => {
  it("puts volatile personas on tilt after a big loss and remembers the rival", () => {
    for (const slug of ["maniac", "loose-aggressive"]) {
      const store = new MoodStore();
      const mood = store.recordHandOutcome("r1", "ai1", {
        netBB: -30,
        wonHand: false,
        lostShowdown: true,
        rivalName: "阿强",
        personaSlug: slug,
      });
      expect(mood).toMatchObject({
        state: "tilted",
        intensity: 2,
        rivalName: "阿强",
        handsLeft: 4,
      });
      expect(mood?.reason).toContain("阿强");
      expect(mood?.reason).toContain("情绪略微上头");
      expect(store.getMood("r1", "ai1")).toEqual(mood);
    }
  });

  it("puts steady personas into cautious mode unless the loss is catastrophic", () => {
    for (const slug of ["tight-aggressive", "balanced", "nit-rock"]) {
      const store = new MoodStore();
      const mood = store.recordHandOutcome("r1", "ai1", {
        netBB: -30,
        wonHand: false,
        lostShowdown: true,
        rivalName: "老王",
        personaSlug: slug,
      });
      expect(mood).toMatchObject({
        state: "cautious",
        intensity: 1,
        handsLeft: 3,
      });
      expect(mood?.reason).toContain("短暂收紧");
      expect(mood?.rivalName).toBeUndefined();
    }

    // A catastrophic loss (-45 or worse) tilts even a TAG.
    const tagStore = new MoodStore();
    const catastrophic = tagStore.recordHandOutcome("r1", "ai1", {
      netBB: -45,
      wonHand: false,
      lostShowdown: true,
      rivalName: "老王",
      personaSlug: "tight-aggressive",
    });
    expect(catastrophic).toMatchObject({
      state: "tilted",
      intensity: 2,
      rivalName: "老王",
      handsLeft: 3,
    });
    // Missing rival falls back to a generic reason without rivalName.
    const noRival = tagStore.recordHandOutcome("r2", "ai2", {
      netBB: -55,
      wonHand: false,
      lostShowdown: true,
      personaSlug: "tight-aggressive",
    });
    expect(noRival).toMatchObject({
      state: "tilted",
      intensity: 3,
      handsLeft: 3,
    });
    expect(noRival?.reason).toContain("刚经历大底池失利");
    expect(noRival?.rivalName).toBeUndefined();
  });

  it("tilts on cumulative bleeding across three losing hands", () => {
    const store = new MoodStore();
    const base = {
      wonHand: false,
      lostShowdown: false,
      personaSlug: "maniac",
    };
    expect(
      store.recordHandOutcome("r1", "ai1", { ...base, netBB: -5 }),
    ).toBeNull();
    expect(
      store.recordHandOutcome("r1", "ai1", { ...base, netBB: -5 }),
    ).toBeNull();
    const mood = store.recordHandOutcome("r1", "ai1", {
      ...base,
      netBB: -5,
      rivalName: "阿强",
    });
    expect(mood).toMatchObject({
      state: "tilted",
      intensity: 1,
      rivalName: "阿强",
      handsLeft: 4,
    });
  });

  it("enters confident mode on big wins or win streaks", () => {
    const store = new MoodStore();
    const big = store.recordHandOutcome("r1", "ai1", {
      netBB: 25,
      wonHand: true,
      lostShowdown: false,
      personaSlug: "balanced",
    });
    expect(big).toMatchObject({
      state: "confident",
      intensity: 1,
      handsLeft: 3,
    });
    const huge = store.recordHandOutcome("r1", "ai2", {
      netBB: 45,
      wonHand: true,
      lostShowdown: false,
      personaSlug: "balanced",
    });
    expect(huge).toMatchObject({ state: "confident", intensity: 2 });

    // Win streak of 3 small wins triggers confident at intensity 1.
    const streakStore = new MoodStore();
    const small = {
      netBB: 3,
      wonHand: true,
      lostShowdown: false,
      personaSlug: "balanced",
    };
    expect(streakStore.recordHandOutcome("r1", "ai1", small)).toBeNull();
    expect(streakStore.recordHandOutcome("r1", "ai1", small)).toBeNull();
    expect(streakStore.recordHandOutcome("r1", "ai1", small)).toMatchObject({
      state: "confident",
      intensity: 1,
    });
    // 4th consecutive win bumps intensity to 2.
    expect(streakStore.recordHandOutcome("r1", "ai1", small)).toMatchObject({
      state: "confident",
      intensity: 2,
    });
  });

  it("fades back to null after handsLeft neutral hands", () => {
    const store = new MoodStore();
    const first = store.recordHandOutcome("r1", "ai1", {
      netBB: -50,
      wonHand: false,
      lostShowdown: true,
      rivalName: "阿强",
      personaSlug: "maniac",
    });
    expect(first?.handsLeft).toBe(4);

    const neutral = {
      netBB: 0,
      wonHand: false,
      lostShowdown: false,
      personaSlug: "maniac",
    };
    expect(store.recordHandOutcome("r1", "ai1", neutral)?.handsLeft).toBe(3);
    expect(store.recordHandOutcome("r1", "ai1", neutral)?.handsLeft).toBe(2);
    expect(store.recordHandOutcome("r1", "ai1", neutral)?.handsLeft).toBe(1);
    expect(store.recordHandOutcome("r1", "ai1", neutral)).toBeNull();
    expect(store.getMood("r1", "ai1")).toBeNull();
  });

  it("returns defensive copies and supports pruneTo / clearRoom", () => {
    const store = new MoodStore();
    const mood = store.recordHandOutcome("r1", "ai1", {
      netBB: 20,
      wonHand: true,
      lostShowdown: false,
      personaSlug: "balanced",
    }) as AiMoodView;
    mood.state = "calm";
    mood.handsLeft = 99;
    // Mutating the returned view must not change internal state.
    expect(store.getMood("r1", "ai1")).toMatchObject({
      state: "confident",
      handsLeft: 3,
    });

    store.recordHandOutcome("r1", "ai2", {
      netBB: 20,
      wonHand: true,
      lostShowdown: false,
      personaSlug: "balanced",
    });
    store.pruneTo("r1", new Set(["ai2"]));
    expect(store.getMood("r1", "ai1")).toBeNull();
    expect(store.getMood("r1", "ai2")).not.toBeNull();

    store.clearRoom("r1");
    expect(store.getMood("r1", "ai2")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Task 3.4: TableTalkManager
// ---------------------------------------------------------------------------

describe("TableTalkManager", () => {
  afterEach(() => {
    // Each test uses fresh instances; singleton is not touched here.
  });

  it("enforces the 3-hand gap and 25-second cooldown", () => {
    const manager = new TableTalkManager();
    const base = {
      roomId: "r1",
      userId: "ai1",
      personaSlug: "maniac",
      event: "monster_win" as TableTalkEvent,
      rivalName: "阿强",
    };
    expect(MIN_HAND_GAP).toBe(3);
    expect(MIN_TIME_GAP_MS).toBe(25_000);
    const t0 = 1_000_000;
    const first = manager.maybeSpeak(
      { ...base, handNo: 10, nowMs: t0 },
      () => 0,
    );
    expect(first).toBeTruthy();

    // Too soon by hand count, even 10 minutes later.
    expect(
      manager.maybeSpeak({ ...base, handNo: 11, nowMs: t0 + 600_000 }, () => 0),
    ).toBeNull();
    expect(
      manager.maybeSpeak({ ...base, handNo: 12, nowMs: t0 + 600_000 }, () => 0),
    ).toBeNull();
    // Hand gap met but time gap only 1s → still blocked.
    expect(
      manager.maybeSpeak({ ...base, handNo: 13, nowMs: t0 + 1_000 }, () => 0),
    ).toBeNull();
    // Both gaps met → allowed.
    expect(
      manager.maybeSpeak({ ...base, handNo: 13, nowMs: t0 + 25_000 }, () => 0),
    ).toBeTruthy();
  });

  it("uses persona-specific base probabilities and boosts bluff_revealed", () => {
    expect(tableTalkProbability("maniac", "monster_win")).toBeCloseTo(0.32, 6);
    expect(tableTalkProbability("loose-aggressive", "monster_win")).toBeCloseTo(0.25, 6);
    expect(tableTalkProbability("balanced", "monster_win")).toBeCloseTo(0.18, 6);
    expect(tableTalkProbability("tight-aggressive", "monster_win")).toBeCloseTo(0.14, 6);
    expect(tableTalkProbability("calling-station", "monster_win")).toBeCloseTo(0.2, 6);
    expect(tableTalkProbability("nit-rock", "monster_win")).toBeCloseTo(0.1, 6);
    expect(tableTalkProbability(null, "monster_win")).toBeCloseTo(0.18, 6);

    expect(tableTalkProbability("maniac", "bluff_revealed")).toBeCloseTo(0.48, 6);
    expect(tableTalkProbability("loose-aggressive", "bluff_revealed")).toBeCloseTo(0.375, 6);
    expect(tableTalkProbability("balanced", "bluff_revealed")).toBeCloseTo(0.27, 6);
    expect(tableTalkProbability("tight-aggressive", "bluff_revealed")).toBeCloseTo(0.21, 6);
    expect(tableTalkProbability("nit-rock", "bluff_revealed")).toBeCloseTo(0.15, 6);
    expect(tableTalkProbability("calling-station", "bluff_revealed")).toBeCloseTo(0.3, 6);

    const manager = new TableTalkManager();
    // rng 0.2 would pass for maniac bluff_revealed (0.48) but fail for
    // nit-rock base probability (0.1).
    const tax = {
      roomId: "r1",
      userId: "ai1",
      event: "bluff_revealed" as TableTalkEvent,
      handNo: 1,
      nowMs: 1000,
    };
    expect(
      manager.maybeSpeak({ ...tax, personaSlug: "nit-rock" }, () => 0.2),
    ).toBeNull();
    expect(
      manager.maybeSpeak({ ...tax, personaSlug: "maniac" }, () => 0.2),
    ).toBeTruthy();
  });

  it("never repeats the previous line consecutively", () => {
    const manager = new TableTalkManager();
    const base = {
      roomId: "r1",
      userId: "ai1",
      personaSlug: "tight-aggressive",
      event: "bad_beat_loss" as TableTalkEvent,
      rivalName: "阿强",
    };
    const lines: string[] = [];
    let now = 1_000_000;
    for (let i = 0; i < 5; i++) {
      const text = manager.maybeSpeak(
        { ...base, handNo: 1 + i * 3, nowMs: now },
        () => 0,
      );
      expect(text).toBeTruthy();
      lines.push(text!);
      now += 30_000;
    }
    for (let i = 1; i < lines.length; i++) {
      expect(lines[i]).not.toBe(lines[i - 1]);
    }
  });

  it("interpolates rivalName and falls back to 你 when absent", () => {
    const base = {
      roomId: "r1",
      userId: "ai1",
      personaSlug: "loose-aggressive",
      event: "bluff_revealed" as TableTalkEvent,
      handNo: 1,
      nowMs: 1000,
    };
    // rng sequence: first roll passes probability, second picks line index 0
    // ("哈哈，{rival}居然真被我演到了").
    const seq = (vals: number[]) => {
      let i = 0;
      return () => vals[Math.min(i++, vals.length - 1)];
    };
    const withRival = new TableTalkManager().maybeSpeak(
      { ...base, rivalName: "阿强" },
      seq([0, 0]),
    );
    expect(withRival).toBe("哈哈，阿强居然真被我演到了");
    const withoutRival = new TableTalkManager().maybeSpeak(
      base,
      seq([0, 0]),
    );
    expect(withoutRival).toBe("哈哈，你居然真被我演到了");
  });

  it("provides natural short Chinese lines for every persona and event without AI/card leaks", () => {
    const personas = [
      "tight-aggressive",
      "loose-aggressive",
      "maniac",
      "balanced",
      "calling-station",
      "nit-rock",
      null,
    ];
    const events: TableTalkEvent[] = [
      "bluff_revealed",
      "monster_win",
      "hero_call_win",
      "bad_beat_loss",
      "big_fold_win",
    ];
    for (const personaSlug of personas) {
      for (const event of events) {
        const manager = new TableTalkManager();
        let seen = 0;
        for (let i = 0; i < 3; i++) {
          // Each event has at least 2-3 lines; vary the pick index.
          let call = 0;
          const rng = () => (call++ === 0 ? 0 : i / 3);
          const text = manager.maybeSpeak(
            {
              roomId: "r1",
              userId: "ai1",
              personaSlug,
              event,
              rivalName: "阿强",
              handNo: 1 + i * 3,
              nowMs: 1_000_000 + i * 30_000,
            },
            rng,
          );
          expect(text, `${personaSlug}/${event}`).toBeTruthy();
          seen += 1;
          expect(text!).not.toMatch(/AI|机器人|底牌|红桃|黑桃|方块|梅花/i);
          expect(text!).not.toMatch(/\b[2-9TJQKA][hdcs]\b/);
          expect(text!.length).toBeGreaterThanOrEqual(5);
          expect(text!.length).toBeLessThanOrEqual(25);
        }
        expect(seen).toBe(3);
      }
    }
  });

  it("clearRoom resets the room cooldown", () => {
    const manager = new TableTalkManager();
    const input = {
      roomId: "r1",
      userId: "ai1",
      personaSlug: "maniac",
      event: "monster_win" as TableTalkEvent,
      handNo: 1,
      nowMs: 1000,
    };
    expect(manager.maybeSpeak(input, () => 0)).toBeTruthy();
    expect(manager.maybeSpeak({ ...input, handNo: 2, nowMs: 1500 }, () => 0)).toBeNull();
    manager.clearRoom("r1");
    expect(manager.maybeSpeak({ ...input, handNo: 2, nowMs: 1500 }, () => 0)).toBeTruthy();
    manager.resetForTests();
    expect(manager.maybeSpeak({ ...input, handNo: 2, nowMs: 1500 }, () => 0)).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Task 3.3/3.5: prompt myMood + persona fingerprints
// ---------------------------------------------------------------------------

describe("prompt myMood and persona fingerprints", () => {
  function player(overrides: Partial<PlayerState>): PlayerState {
    return {
      userId: "u1",
      username: "AI_XiaoZhi",
      seatIndex: 0,
      chips: 148,
      bet: 0,
      totalBet: 2,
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
    return {
      phase: "flop",
      communityCards: [
        { rank: "Q", suit: "spades" },
        { rank: "7", suit: "diamonds" },
        { rank: "2", suit: "clubs" },
      ],
      pot: 9,
      sidePots: [],
      players: [
        player({
          userId: "ai1",
          username: "AI_XiaoZhi",
          cards: [
            { rank: "A", suit: "hearts" },
            { rank: "K", suit: "diamonds" },
          ],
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

  it("injects myMood only when a mood is present", () => {
    const mood: AiMoodView = {
      state: "tilted",
      intensity: 2,
      reason: "刚输给 阿强 大底池，情绪略微上头，反击欲偏强",
      rivalName: "阿强",
      handsLeft: 3,
    };
    const without = buildDecisionContext(state(), "ai1") as Record<
      string,
      unknown
    >;
    expect(without).not.toHaveProperty("myMood");

    const nullMood = buildDecisionContext(
      state(),
      "ai1",
      undefined,
      null,
      undefined,
      undefined,
      undefined,
      null,
    ) as Record<string, unknown>;
    expect(nullMood).not.toHaveProperty("myMood");

    const withMood = buildDecisionContext(
      state(),
      "ai1",
      undefined,
      null,
      undefined,
      undefined,
      undefined,
      mood,
    ) as Record<string, unknown>;
    expect(withMood.myMood).toEqual(mood);
    expect(buildSystemPrompt(null)).toContain("myMood 若存在");
  });

  it("gives the four active personas distinct scale and line fingerprints", () => {
    const bySlug = Object.fromEntries(
      PERSONA_SEEDS.map((seed) => [seed.slug, seed]),
    );
    expect(bySlug["tight-aggressive"].promptSection).toContain("2/3 底池");
    expect(bySlug["tight-aggressive"].promptSection).toContain(
      "翻前少平跟、多 3-bet",
    );
    expect(bySlug["tight-aggressive"].promptSection).toContain(
      "河牌极少用纯空气牌诈唬",
    );
    expect(bySlug["loose-aggressive"].promptSection).toContain("延迟 c-bet");
    expect(bySlug["loose-aggressive"].promptSection).toContain("float");
    expect(bySlug["loose-aggressive"].promptSection).toContain("1.5 倍超池");
    expect(bySlug["maniac"].promptSection).toContain("3x/4x");
    expect(bySlug["maniac"].promptSection).toContain("check-raise");
    expect(bySlug["maniac"].promptSection).toContain("1.5 倍超池");
    expect(bySlug["balanced"].promptSection).toContain("干燥面 1/3 底池");
    expect(bySlug["balanced"].promptSection).toContain("湿润面 2/3 底池");

    // aiNote descriptions stay in sync with the persona fingerprints.
    expect(personaNoteBySlug["tight-aggressive"]).toContain("2/3 底池");
    expect(personaNoteBySlug["loose-aggressive"]).toContain("延迟 c-bet");
    expect(personaNoteBySlug["maniac"]).toContain("check-raise");
    expect(personaNoteBySlug["balanced"]).toContain("干燥面 1/3 底池");
    // Numeric seeds remain unchanged.
    expect(bySlug["tight-aggressive"].temperature).toBe(0.5);
    expect(bySlug["loose-aggressive"].temperature).toBe(0.9);
    expect(bySlug["maniac"].temperature).toBe(1.0);
    expect(bySlug["balanced"].temperature).toBe(0.6);
  });
});
