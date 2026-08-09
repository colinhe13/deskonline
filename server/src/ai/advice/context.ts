import type { GameState } from "../../poker/types.js";
import type { HandRecord, ProfileView } from "../profiling/types.js";
import { formatCard, positionOf } from "../prompt.js";
import { formatHand } from "../profiling/summarizer.js";
import type { AdviceContext } from "./types.js";

const PROFILE_GUIDANCE =
  "opponentProfiles 是对同桌对手的行为统计与风格评价（仅样本充足时提供）。stats.foldToCbet/foldToRaise 偏高 → 可建议对其持续下注/加注施压；stats.wtsd 偏高 → 建议取消诈唬、只打价值。AI 对手没有画像，只能依据行动历史推断。";

const RECENT_HANDS_LIMIT = 3;

// Builds the advice input strictly from the requesting player's isolated
// view (getStateForPlayer output), so opponent hole cards and undealt
// community cards can never leak into the prompt.
export function buildAdviceContext(
  playerVisibleState: GameState,
  userId: string,
  profiles: ProfileView[],
  recentHands: HandRecord[],
): AdviceContext {
  const state = playerVisibleState;
  const n = state.players.length;
  const myIndex = state.players.findIndex((p) => p.userId === userId);
  const me = state.players[myIndex];

  const seated = new Set(state.players.map((p) => p.userId));
  const usableProfiles = (profiles ?? [])
    .filter((p) => p.ready && seated.has(p.userId) && p.userId !== userId)
    .map((p) => ({
      name: p.username,
      stats: p.stats,
      note: p.note ?? undefined,
    }));

  const recent = (recentHands ?? [])
    .slice(-RECENT_HANDS_LIMIT)
    .map((r, i) => formatHand(i + 1, r, userId));

  return {
    phase: state.phase,
    handNumber: state.handNumber,
    blinds: { sb: state.smallBlind, bb: state.bigBlind },
    hero: {
      username: me.username,
      position: positionOf(myIndex, state.dealerIndex, n),
      holeCards: me.cards.map(formatCard),
      chips: me.chips,
      betThisRound: me.bet,
      totalInvested: me.totalBet,
      folded: me.folded,
    },
    toCall: Math.max(0, state.currentBet - me.bet),
    pot: state.pot,
    currentBet: state.currentBet,
    communityCards: state.communityCards.map(formatCard),
    opponents: state.players
      .filter((p) => p.userId !== userId)
      .map((p) => ({
        userId: p.userId,
        username: p.username,
        seatIndex: p.seatIndex,
        position: positionOf(state.players.indexOf(p), state.dealerIndex, n),
        chips: p.chips,
        betThisRound: p.bet,
        totalInvested: p.totalBet,
        status: p.folded
          ? ("folded" as const)
          : p.allIn
            ? ("allin" as const)
            : ("active" as const),
      })),
    history: [...(state.actionLog ?? [])],
    opponentProfiles: usableProfiles,
    recentShowdowns: recent,
  };
}

export function adviceProfileGuidance(): string {
  return PROFILE_GUIDANCE;
}
