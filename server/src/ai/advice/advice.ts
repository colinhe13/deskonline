import { evaluateHand, describeHand } from "../../poker/evaluator.js";
import { callLlm } from "../llm.client.js";
import { config } from "../../config.js";
import { profileStore } from "../profiling/store.js";
import { selfReviewStore } from "../selfreview/store.js";
import type { PokerEngine } from "../../poker/engine.js";
import { buildAdviceContext } from "./context.js";
import { ADVICE_SYSTEM_PROMPT, buildAdviceUserMessage } from "./prompt.js";
import { estimateEquity } from "./equity.js";
import { parseRange, type HoldingPattern } from "./range.js";
import { adviceStore } from "./store.js";
import {
  adviceLlmSchema,
  type AdviceMetrics,
  type AdviceOpponentRange,
  type AdviceResult,
} from "./types.js";

// Runs one advice generation for a seated player whose turn it is. Reads
// only the player-isolated state view; pushes nothing to the game loop.
export async function generateAdvice(
  engine: PokerEngine,
  roomId: string,
  userId: string,
): Promise<AdviceResult> {
  // Snapshot the decision point before any await: if the hand advances
  // while the LLM is thinking, the result stays attached to this moment.
  const view = engine.getStateForPlayer(userId);
  const me = view.players.find((p) => p.userId === userId);
  if (!me) throw new Error("ADVICE_PLAYER_MISSING");

  const toCall = Math.max(0, view.currentBet - me.bet);
  const decisionPoint = {
    phase: view.phase,
    handNumber: view.handNumber,
    actionLogLength: view.actionLog.length,
    pot: view.pot,
    toCall,
    generatedAt: Date.now(),
  };

  const knownCards = [...me.cards, ...view.communityCards];
  const madeHandName =
    knownCards.length >= 5 ? describeHand(evaluateHand(knownCards)) : null;

  const metrics: AdviceMetrics = {
    madeHandName,
    equity: null,
    equityIterations: 0,
    potOdds: computePotOdds(view.pot, toCall),
  };

  const seatedIds = new Set(view.players.map((p) => p.userId));
  const profiles = profileStore
    .getViews(roomId)
    .filter((v) => seatedIds.has(v.userId));
  const recentHands = selfReviewStore.getRecentHands(roomId);
  const context = buildAdviceContext(view, userId, profiles, recentHands);

  let llm: AdviceResult["llm"];
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), config.aiTimeoutMs + 500);
    });
    const raw = await Promise.race([
      callLlm(ADVICE_SYSTEM_PROMPT, buildAdviceUserMessage(context), {
        maxTokens: config.aiAdviceMaxTokens,
      }),
      timeout,
    ]);
    if (timer) clearTimeout(timer);
    if (raw) {
      const parsed = adviceLlmSchema.safeParse(raw);
      if (parsed.success) llm = parsed.data;
      else
        console.warn(
          `[advice] LLM output failed schema validation: ${parsed.error.issues
            .map((i) => `${i.path.join(".") || "(root)"}:${i.code}`)
            .join(", ")}`,
        );
    }
  } catch (err) {
    console.error("[advice] LLM call failed", err);
  }

  // Match LLM ranges to live opponents by seat; unmatched seats fall back to
  // a uniform random range (empty holdings).
  const opponentRanges: AdviceOpponentRange[] = [];
  const rangesBySeat = new Map(
    (llm?.opponentRanges ?? []).map((r) => [r.seatIndex, r]),
  );
  for (const opp of context.opponents) {
    if (opp.status === "folded") continue;
    const match = rangesBySeat.get(opp.seatIndex);
    opponentRanges.push({
      userId: opp.userId,
      username: opp.username,
      seatIndex: opp.seatIndex,
      rangeText: match?.rangeText ?? "随机范围",
      holdings: (match?.holdings ?? []) as HoldingPattern[],
    });
  }

  const equity = estimateEquity({
    holeCards: me.cards,
    communityCards: view.communityCards,
    opponents: opponentRanges.map((r) => ({
      holdings: parseRange(r.holdings, knownCards),
    })),
    iterations: config.aiAdviceIterations,
  });
  metrics.equity = equity.iterationsUsed > 0 ? equity.equity : null;
  metrics.equityIterations = equity.iterationsUsed;

  const result: AdviceResult = {
    status: llm ? "full" : "metrics-only",
    metrics,
    ...(llm ? { llm } : {}),
    opponentRanges,
    decisionPoint,
  };
  adviceStore.set(roomId, userId, result);
  return result;
}

export function computePotOdds(pot: number, toCall: number) {
  if (toCall <= 0) return null;
  return { toCall, requiredEquity: toCall / (pot + toCall) };
}
