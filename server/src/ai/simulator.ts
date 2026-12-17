import { PokerEngine, type HandResult } from "../poker/engine.js";
import type { ActionOption, GameState } from "../poker/types.js";
import { analyzeHand, type HandAnalysis } from "./handAnalyzer.js";
import { deriveBettingMath } from "./prompt.js";
import { buildEquityHint } from "./equityRanges.js";
import {
  applyFoldCaps,
  hasEquityAdvantage,
  normalizePolicyOptions,
  samplePolicyOption,
  type PolicyOption,
} from "./decision.js";
import type { SizingContext } from "./sizing.js";
import { ProfileStore } from "./profiling/store.js";
import { computeRates, createStats } from "./profiling/stats.js";
import { buildHandRecord } from "./profiling/handRecord.js";
import { personaNoteBySlug } from "./profiling/aiNote.js";
import { SelfReviewStore } from "./selfreview/store.js";
import { evaluateHandForUser } from "./selfreview/evaluate.js";
import { MoodStore } from "./humanize/mood.js";
import { TableTalkManager, type TableTalkEvent } from "./humanize/tableTalk.js";
import { shouldAiRevealOnFoldWin } from "./humanize/reveal.js";
import { mulberry32 } from "./advice/equity.js";
import { clearHandPlan } from "./handPlan.js";

export interface SimOptions {
  hands: number;
  seed?: number;
  mode?: "mock" | "llm";
  bigBlind?: number;
  startingChips?: number;
}

export interface SimSeatSummary {
  userId: string;
  username: string;
  personaSlug: string;
  hands: number;
  vpip: number | null;
  pfr: number | null;
  threeBet: number | null;
  af: number | null;
  wtsd: number | null;
  foldToCbet: number | null;
  foldToRaise: number | null;
  freeCheckFolds: number;
  foldWins: number;
  foldWinReveals: number;
  moodTriggers: number;
  tableTalks: number;
  netBB: number;
}

export interface SimReport {
  handsPlayed: number;
  illegalActionCount: number;
  totalFreeCheckFolds: number;
  seats: SimSeatSummary[];
}

interface SimSeatDef {
  userId: string;
  username: string;
  personaSlug: string;
}

const SEATS: SimSeatDef[] = [
  { userId: "sim-tag", username: "AI_XiaoZhi", personaSlug: "tight-aggressive" },
  { userId: "sim-lag", username: "AI_LaoWang", personaSlug: "loose-aggressive" },
  { userId: "sim-maniac", username: "AI_XiaoMei", personaSlug: "maniac" },
  { userId: "sim-balanced", username: "AI_AQiang", personaSlug: "balanced" },
];

interface RawPolicyOptionLike {
  action: string;
  weight: number;
  amount?: number;
  size?: string;
}

interface MockWeights {
  fold: number;
  check: number;
  call: number;
  raise: number;
  raiseSize: string;
}

function preflopRaiseToken(personaSlug: string, tier: string): string {
  if (personaSlug === "maniac") return "4x";
  if (personaSlug === "loose-aggressive") {
    return tier === "premium" || tier === "strong" ? "4x" : "3x";
  }
  return "2.5x";
}

function postflopRaiseToken(
  personaSlug: string,
  analysis: HandAnalysis | null,
): string {
  if (personaSlug === "maniac") return "1.5x";
  if (personaSlug === "loose-aggressive") return "pot";
  if (personaSlug === "tight-aggressive") return "2/3";
  // balanced: linear small sizing on dry boards, polarised on wet boards.
  const wetness = analysis?.boardTexture?.wetness ?? "medium";
  return wetness === "dry" ? "1/3" : "2/3";
}

function mockDecisionWeights(
  personaSlug: string,
  state: GameState,
  analysis: HandAnalysis | null,
  math: ReturnType<typeof deriveBettingMath>,
  canCheck: boolean,
): MockWeights {
  const preflop = state.phase === "preflop";
  const tier = preflop
    ? (analysis?.preflopTier ?? "playable")
    : (analysis?.strengthTier ?? "air");
  const draws = analysis?.draws ?? [];
  const strongDraw = draws.some(
    (d) => d.includes("同花听牌") || d.includes("两头顺"),
  );

  if (preflop) {
    const token = preflopRaiseToken(personaSlug, tier);
    const scores: Record<string, number> = {
      premium: 4,
      strong: 3,
      playable: 2,
      speculative: 1,
      trash: 0,
    };
    const score = scores[tier] ?? 2;

    if (canCheck) {
      // BB option: check or raise; no fold outside the injected probe weight.
      const raiseByPersona: Record<string, number[]> = {
        // [trash, speculative, playable, strong, premium]
        "tight-aggressive": [10, 25, 55, 80, 90],
        "loose-aggressive": [30, 50, 70, 85, 90],
        maniac: [45, 60, 80, 90, 92],
        balanced: [15, 35, 60, 80, 88],
      };
      const table =
        raiseByPersona[personaSlug] ?? raiseByPersona.balanced;
      const raise = table[Math.min(4, Math.max(0, score))];
      return {
        fold: 20, // deliberate free-check fold probe; normalization drops it
        check: 100 - raise,
        call: 0,
        raise,
        raiseSize: token,
      };
    }

    const facing: Record<string, [number, number, number][]> = {
      // tier index -> [fold, call, raise]
      "tight-aggressive": [
        [95, 5, 0],
        [75, 20, 5],
        [20, 35, 45],
        [5, 15, 80],
        [5, 15, 80],
      ],
      "loose-aggressive": [
        [45, 35, 20],
        [15, 45, 40],
        [10, 25, 65],
        [5, 10, 85],
        [5, 10, 85],
      ],
      maniac: [
        [20, 40, 40],
        [10, 35, 55],
        [5, 20, 75],
        [5, 10, 85],
        [5, 10, 85],
      ],
      balanced: [
        [85, 10, 5],
        [40, 45, 15],
        [15, 30, 55],
        [5, 15, 80],
        [5, 15, 80],
      ],
    };
    const table = facing[personaSlug] ?? facing.balanced;
    const [fold, call, raise] = table[Math.min(4, Math.max(0, score))];
    // Occasional small adjustment when pot odds are clearly attractive.
    const oddsRelief =
      math.requiredEquity !== null && math.requiredEquity < 0.2 && fold > 0
        ? 10
        : 0;
    const adjFold = Math.max(0, fold - oddsRelief);
    const adjCall = call + (fold - adjFold);
    return {
      fold: adjFold,
      check: 0,
      call: adjCall,
      raise,
      raiseSize: token,
    };
  }

  const token = postflopRaiseToken(personaSlug, analysis);
  if (canCheck) {
    // Betting frequency when checked to, by strength tier and persona.
    const betByPersona: Record<string, Record<string, number>> = {
      "tight-aggressive": {
        monster: 85,
        strong: 70,
        medium: 25,
        weak: 10,
        air: 5,
      },
      "loose-aggressive": {
        monster: 80,
        strong: 70,
        medium: 50,
        weak: 28,
        air: 22,
      },
      maniac: {
        monster: 85,
        strong: 75,
        medium: 65,
        weak: 45,
        air: 40,
      },
      balanced: {
        monster: 80,
        strong: 65,
        medium: 35,
        weak: 15,
        air: 10,
      },
    };
    const table = betByPersona[personaSlug] ?? betByPersona.balanced;
    let raise = table[tier] ?? 10;
    if (strongDraw && (tier === "weak" || tier === "air")) {
      raise = Math.min(70, raise + 20);
    }
    return {
      fold: 20, // deliberate free-check fold probe; normalization drops it
      check: 100 - raise,
      call: 0,
      raise,
      raiseSize: token,
    };
  }

  // Facing a bet postflop.
  let fold = 40;
  let call = 40;
  let raise = 20;
  let row = [40, 40, 20];
  if (tier === "monster") {
    row = [5, 20, 75];
  } else if (tier === "strong") {
    row = [5, 35, 60];
  } else if (tier === "medium") {
    row = [40, 50, 10];
  } else if (tier === "weak") {
    row = strongDraw
      ? [15, 60, 25]
      : personaSlug === "maniac"
        ? [30, 40, 30]
        : personaSlug === "loose-aggressive"
          ? [45, 40, 15]
          : personaSlug === "tight-aggressive"
            ? [75, 20, 5]
            : [65, 30, 5];
  } else {
    // air
    if (strongDraw) {
      row = [15, 55, 30];
    } else {
      row = personaSlug === "maniac"
        ? [45, 20, 35]
        : personaSlug === "loose-aggressive"
          ? [70, 10, 20]
          : personaSlug === "tight-aggressive"
            ? [95, 0, 5]
            : [85, 5, 10];
    }
  }
  if (
    (tier === "medium" || tier === "strong") &&
    personaSlug === "loose-aggressive"
  ) {
    row = [row[0] - 15, row[1], row[2] + 15];
  } else if (tier === "medium" && personaSlug === "maniac") {
    row = [15, 45, 40];
  } else if (tier === "medium" && personaSlug === "tight-aggressive") {
    row = [45, 45, 10];
  } else if (tier === "medium" && personaSlug === "balanced") {
    row = [40, 50, 10];
  } else if (tier === "strong" && personaSlug === "maniac") {
    row = [5, 25, 70];
  }
  [fold, call, raise] = row;
  const oddsRelief =
    math.requiredEquity !== null && math.requiredEquity < 0.22 && fold > 10
      ? 10
      : 0;
  const adjFold = Math.max(0, fold - oddsRelief);
  const adjCall = call + (fold - adjFold);
  return {
    fold: adjFold,
    check: 0,
    call: adjCall,
    raise,
    raiseSize: token,
  };
}

// Builds a realistic persona-flavoured raw policy from deterministic heuristics
// and then runs it through the exact production normalization/caps/sampling
// pipeline. On free-check spots it deliberately mixes in a fold weight so the
// simulation proves normalizePolicyOptions filters it out 100% of the time.
function buildMockPolicy(
  personaSlug: string,
  state: GameState,
  userId: string,
  actions: ActionOption[],
  analysis: HandAnalysis | null,
  math: ReturnType<typeof deriveBettingMath>,
): PolicyOption[] | null {
  const me = state.players.find((p) => p.userId === userId)!;
  const canCheck = actions.some((a) => a.type === "check");
  const canCall = actions.some((a) => a.type === "call");
  const canRaise = actions.some((a) => a.type === "raise");
  const canAllin = actions.some((a) => a.type === "allin");
  const canFold = !canCheck && actions.some((a) => a.type === "fold");

  const w = mockDecisionWeights(
    personaSlug,
    state,
    analysis,
    math,
    canCheck,
  );
  const raw: RawPolicyOptionLike[] = [];

  if (canCheck) {
    // Deliberate probe: a fold option on a free check must be dropped.
    raw.push({ action: "fold", weight: Math.max(1, w.fold) });
    raw.push({ action: "check", weight: Math.max(1, w.check) });
    if (canRaise && w.raise > 0) {
      raw.push({ action: "raise", weight: w.raise, size: w.raiseSize });
    }
    if (canAllin && !canRaise) {
      raw.push({ action: "allin", weight: Math.max(1, w.raise || 10) });
    }
  } else {
    let callW = w.call;
    let raiseW = w.raise;
    let allinW = 0;
    if (!canCall && canAllin) {
      allinW += callW;
      callW = 0;
    }
    if (!canRaise) {
      if (canCall) callW += raiseW;
      else if (canAllin) allinW += raiseW;
      raiseW = 0;
    }
    if (canFold && w.fold > 0) raw.push({ action: "fold", weight: w.fold });
    if (canCall && callW > 0) raw.push({ action: "call", weight: callW });
    if (canRaise && raiseW > 0) {
      raw.push({ action: "raise", weight: raiseW, size: w.raiseSize });
    }
    if (canAllin && allinW > 0) {
      raw.push({ action: "allin", weight: allinW });
    }
  }

  if (raw.length === 0) {
    const fallback =
      actions.find((a) => a.type === "check") ??
      actions.find((a) => a.type === "fold") ??
      actions.find((a) => a.type === "call") ??
      actions.find((a) => a.type === "allin");
    if (fallback) raw.push({ action: fallback.type, weight: 100 });
  }

  const sizingCtx: SizingContext = {
    phase: state.phase,
    pot: state.pot,
    bigBlind: state.bigBlind,
    currentBet: state.currentBet,
    playerBet: me.bet,
    chips: me.chips,
    minRaise: state.minRaise,
  };
  const normalized = normalizePolicyOptions(raw, actions, sizingCtx);
  if (!normalized) {
    const fallback =
      actions.find((a) => a.type === "check") ??
      actions.find((a) => a.type === "fold") ??
      actions.find((a) => a.type === "call") ??
      actions.find((a) => a.type === "allin");
    return fallback
      ? [
          {
            action: fallback.type,
            weight: 1,
            amount: fallback.type === "call" ? fallback.amount : undefined,
          },
        ]
      : null;
  }

  let equityHint: ReturnType<typeof buildEquityHint> | undefined;
  try {
    // Mock mode stays offline/fast: the equity anchor is advisory and only
    // matters for fold caps, which we still apply via the committed flag.
    equityHint = undefined;
  } catch {
    equityHint = undefined;
  }
  const clamped = applyFoldCaps(normalized, actions, {
    committed: math.committed,
    equityAdvantage: hasEquityAdvantage(equityHint, math, state.phase),
  });
  return clamped;
}

function fallbackAction(actions: ActionOption[]): {
  action: "check" | "fold" | "call" | "allin";
  amount?: number;
} | null {
  const pick =
    actions.find((a) => a.type === "check") ??
    actions.find((a) => a.type === "fold") ??
    actions.find((a) => a.type === "call") ??
    actions.find((a) => a.type === "allin");
  if (!pick) return null;
  return { action: pick.type as "check" | "fold" | "call" | "allin", amount: pick.amount };
}

export async function runOfflineAiSimulation(
  opts: SimOptions,
): Promise<SimReport> {
  const hands = Math.max(0, Math.floor(opts.hands));
  const seed = opts.seed ?? 42;
  const mode = opts.mode ?? "mock";
  const bigBlind = opts.bigBlind ?? 2;
  const smallBlind = Math.max(1, Math.floor(bigBlind / 2));
  const startingChips = opts.startingChips ?? 1000;
  const rng = mulberry32(seed);
  const roomId = "sim-room";
  const profiles = new ProfileStore();
  const selfReview = new SelfReviewStore();
  const moods = new MoodStore();
  const talk = new TableTalkManager();

  const seatByUser = new Map(SEATS.map((s) => [s.userId, s]));
  const buyIns = new Map<string, number>();
  const counters = new Map<
    string,
    {
      hands: number;
      freeCheckFolds: number;
      foldWins: number;
      foldWinReveals: number;
      moodTriggers: number;
      tableTalks: number;
    }
  >();
  for (const s of SEATS) {
    buyIns.set(s.userId, startingChips);
    counters.set(s.userId, {
      hands: 0,
      freeCheckFolds: 0,
      foldWins: 0,
      foldWinReveals: 0,
      moodTriggers: 0,
      tableTalks: 0,
    });
  }

  let lastResult: HandResult | null = null;
  const engine = new PokerEngine(
    SEATS.map((s, i) => ({
      userId: s.userId,
      username: s.username,
      seatIndex: i,
      chips: startingChips,
      isAi: true,
    })),
    smallBlind,
    bigBlind,
    0,
    (type, payload) => {
      if (type === "poker:hand_result") lastResult = payload as HandResult;
    },
    1,
  );

  let illegalActionCount = 0;
  let totalFreeCheckFolds = 0;
  let handsPlayed = 0;

  const topUp = () => {
    const st = engine.getState();
    for (const p of st.players) {
      if (p.chips < bigBlind * 10) {
        const added = startingChips - p.chips;
        if (added > 0) {
          p.chips = startingChips;
          buyIns.set(p.userId, (buyIns.get(p.userId) ?? 0) + added);
        }
      }
    }
  };

  for (let handNo = 1; handNo <= hands; handNo++) {
    if (handNo === 1) {
      topUp();
      engine.startHand();
    } else {
      topUp();
      if (!engine.nextHand()) break;
    }
    for (const s of SEATS) {
      counters.get(s.userId)!.hands += 1;
    }

    let guard = 0;
    while (engine.getState().phase !== "settled" && guard < 2000) {
      guard++;
      const state = engine.getState();
      if (state.phase === "showdown") break;
      const current = state.players[state.currentPlayerIndex];
      if (!current) break;
      const seatDef = seatByUser.get(current.userId);
      if (!seatDef) break; // simulator seats only
      const actions = engine.getAvailableActionsForPlayer(current.userId);
      if (actions.length === 0) break;
      const canCheck = actions.some((a) => a.type === "check");
      const analysis = analyzeHand(current.cards, state.communityCards);
      const math = deriveBettingMath(state, current.userId);
      const handKey = `sim-${seed}-${handNo}`;

      let chosen: { action: string; amount?: number } | null = null;
      if (mode === "llm") {
        const { decideAiAction } = await import("./decision.js");
        const profilesForCtx = profiles.getViews(roomId);
        const result = await decideAiAction(
          state,
          current.userId,
          actions,
          profilesForCtx,
          selfReview.getSelfReview(roomId, current.userId),
          selfReview.getRecentHands(roomId),
          {
            handKey,
            mood: moods.getMood(roomId, current.userId),
          },
        );
        chosen = { action: result.action, amount: result.amount };
      } else {
        const policy = buildMockPolicy(
          seatDef.personaSlug,
          state,
          current.userId,
          actions,
          analysis,
          math,
        );
        if (policy && policy.length > 0) {
          const picked = samplePolicyOption(policy, rng());
          chosen = { action: picked.action, amount: picked.amount };
        }
      }
      if (!chosen) chosen = fallbackAction(actions);
      if (!chosen) break;

      if (canCheck && chosen.action === "fold") {
        const c = counters.get(current.userId)!;
        c.freeCheckFolds += 1;
        totalFreeCheckFolds += 1;
      }

      let applied = engine.handleAction(
        current.userId,
        chosen.action,
        chosen.amount,
      );
      if (!applied) {
        illegalActionCount += 1;
        const fb = fallbackAction(actions);
        if (!fb) break;
        applied = engine.handleAction(current.userId, fb.action, fb.amount);
        if (!applied) break;
      }
      if (mode === "llm") clearHandPlan(handKey);
    }

    const finalState = engine.getState();
    const result = lastResult as HandResult | null;
    lastResult = null;
    if (!result) {
      // Defensive: the hand could not be settled; stop rather than hang.
      break;
    }
    handsPlayed += 1;

    const record = buildHandRecord(
      engine.getHandHistory(),
      result,
      handNo,
    );
    for (const p of finalState.players) {
      const def = seatByUser.get(p.userId);
      if (!def) continue;
      profiles.recordHand(roomId, p.userId, p.username, record);
      const profile = profiles.getProfile(roomId, p.userId);
      if (profile && profile.note == null) {
        const note = personaNoteBySlug[def.personaSlug];
        if (note) profiles.setNote(roomId, p.userId, note);
      }
    }
    selfReview.recordHand(roomId, record);

    for (const p of finalState.players) {
      const def = seatByUser.get(p.userId);
      if (!def || p.cards.length !== 2) continue;
      const evaluation = evaluateHandForUser(
        record,
        p.userId,
        p.cards,
        finalState.communityCards,
      );
      selfReview.recordEvaluation(roomId, p.userId, evaluation);

      const winAmount = result.winners
        .filter((w) => w.userId === p.userId)
        .reduce((sum, w) => sum + w.amount, 0);
      const wonHand = result.winners.some((w) => w.userId === p.userId);
      const opponentWinner = result.winners.find(
        (w) => w.userId !== p.userId,
      );
      const rivalName = opponentWinner
        ? finalState.players.find((pl) => pl.userId === opponentWinner.userId)
            ?.username
        : undefined;
      const before = moods.getMood(roomId, p.userId);
      const after = moods.recordHandOutcome(roomId, p.userId, {
        netBB: (winAmount - p.totalBet) / Math.max(1, finalState.bigBlind),
        wonHand,
        lostShowdown:
          !wonHand && record.showdownParticipantIds.includes(p.userId),
        rivalName,
        personaSlug: def.personaSlug,
      });
      if (after && after.state !== before?.state) {
        counters.get(p.userId)!.moodTriggers += 1;
      }
    }

    // Voluntary fold-win reveal decision.
    let foldWinReveal: { userId: string; wasBluff: boolean } | null = null;
    if (
      result.reason === "fold" &&
      result.winners.length === 1 &&
      seatByUser.has(result.winners[0].userId)
    ) {
      const winnerId = result.winners[0].userId;
      const winner = finalState.players.find((p) => p.userId === winnerId);
      const def = seatByUser.get(winnerId)!;
      if (winner && winner.cards.length === 2) {
        const analysis = analyzeHand(
          winner.cards,
          finalState.communityCards,
        );
        const evaluation = evaluateHandForUser(
          record,
          winnerId,
          winner.cards,
          finalState.communityCards,
        );
        const wasBluff = evaluation.bluff === "success";
        const potBB = finalState.pot / Math.max(1, finalState.bigBlind);
        const reveal = shouldAiRevealOnFoldWin(
          {
            personaSlug: def.personaSlug,
            strengthTier: analysis?.strengthTier,
            wasBluff,
            potBB,
          },
          rng,
        );
        const c = counters.get(winnerId)!;
        c.foldWins += 1;
        if (reveal && engine.revealCards(winnerId)) {
          c.foldWinReveals += 1;
          foldWinReveal = { userId: winnerId, wasBluff };
        }
      }
    }

    // Persona table talk: at most one line per hand, priority-ordered.
    const bb = Math.max(1, finalState.bigBlind);
    const potBB = finalState.pot / bb;
    const priority: Record<TableTalkEvent, number> = {
      bluff_revealed: 0,
      hero_call_win: 1,
      bad_beat_loss: 2,
      monster_win: 3,
      big_fold_win: 4,
    };
    const candidates: {
      priority: number;
      userId: string;
      event: TableTalkEvent;
      rivalName?: string;
    }[] = [];
    for (const p of finalState.players) {
      const def = seatByUser.get(p.userId);
      if (!def || p.cards.length !== 2) continue;
      const analysis = analyzeHand(p.cards, finalState.communityCards);
      const strengthTier = analysis?.strengthTier;
      const wonHand = result.winners.some((w) => w.userId === p.userId);
      const atShowdown = record.showdownParticipantIds.includes(p.userId);
      const opponentWinner = result.winners.find(
        (w) => w.userId !== p.userId,
      );
      const rivalName = opponentWinner
        ? finalState.players.find(
            (pl) => pl.userId === opponentWinner.userId,
          )?.username
        : undefined;
      let event: TableTalkEvent | null = null;
      if (
        foldWinReveal &&
        foldWinReveal.userId === p.userId &&
        foldWinReveal.wasBluff
      ) {
        event = "bluff_revealed";
      } else if (
        wonHand &&
        atShowdown &&
        record.actions.some(
          (a) =>
            a.userId === p.userId &&
            a.action === "call" &&
            (a.street === "flop" ||
              a.street === "turn" ||
              a.street === "river") &&
            a.amount >= bb,
        )
      ) {
        event = "hero_call_win";
      } else if (
        !wonHand &&
        atShowdown &&
        (strengthTier === "monster" || strengthTier === "strong")
      ) {
        event = "bad_beat_loss";
      } else if (wonHand && strengthTier === "monster") {
        event = "monster_win";
      } else if (wonHand && result.reason === "fold" && potBB >= 8) {
        event = "big_fold_win";
      }
      if (!event) continue;
      let talkRival = rivalName;
      if (wonHand) {
        const other =
          finalState.players.find(
            (pl) => pl.userId !== p.userId && !pl.folded,
          ) ??
          finalState.players.find((pl) => pl.userId !== p.userId);
        talkRival = other?.username;
      }
      candidates.push({
        priority: priority[event],
        userId: p.userId,
        event,
        rivalName: talkRival,
      });
    }
    candidates.sort((a, b) => a.priority - b.priority);
    for (const c of candidates) {
      const def = seatByUser.get(c.userId)!;
      const text = talk.maybeSpeak(
        {
          roomId,
          userId: c.userId,
          personaSlug: def.personaSlug,
          event: c.event,
          rivalName: c.rivalName,
          handNo,
          nowMs: handNo * 15_000,
        },
        rng,
      );
      if (!text) continue;
      counters.get(c.userId)!.tableTalks += 1;
      break;
    }
  }

  const finalPlayers = new Map(
    engine.getState().players.map((p) => [p.userId, p.chips]),
  );
  const seats: SimSeatSummary[] = SEATS.map((def) => {
    const c = counters.get(def.userId)!;
    const profile = profiles.getProfile(roomId, def.userId);
    const rates = computeRates(profile?.stats ?? createStats());
    const chips = finalPlayers.get(def.userId) ?? startingChips;
    const net = (chips - (buyIns.get(def.userId) ?? startingChips)) / bigBlind;
    return {
      userId: def.userId,
      username: def.username,
      personaSlug: def.personaSlug,
      hands: c.hands,
      vpip: rates.vpip,
      pfr: rates.pfr,
      threeBet: rates.threeBet,
      af: rates.af,
      wtsd: rates.wtsd,
      foldToCbet: rates.foldToCbet,
      foldToRaise: rates.foldToRaise,
      freeCheckFolds: c.freeCheckFolds,
      foldWins: c.foldWins,
      foldWinReveals: c.foldWinReveals,
      moodTriggers: c.moodTriggers,
      tableTalks: c.tableTalks,
      netBB: Math.round(net * 10) / 10,
    };
  });

  return {
    handsPlayed,
    illegalActionCount,
    totalFreeCheckFolds,
    seats,
  };
}
