import type { HandResultInfo, PokerState } from "../stores/game";

/** 经典桌可播放的音效提示（由服务端权威快照差异推导）。 */
export type TableSfxCue =
  | "deal"
  | "flip"
  | "chips"
  | "knock"
  | "fold"
  | "allin"
  | "win"
  | "end"
  | "turn";

export interface TableSfxMeta {
  /** 当前玩家是否有可用操作（即是否轮到本人）。 */
  myTurn: boolean;
  /** 当前结算横幅（poker:hand_result）；用于赢家/结束提示。 */
  result: HandResultInfo | null;
  myUserId: string | null;
}

const ACTING_PHASES = new Set(["preflop", "flop", "turn", "river"]);

function playerByUserId(
  state: PokerState,
  userId: string | undefined,
): PokerState["players"][number] | undefined {
  if (!userId) return undefined;
  return state.players.find((player) => player.userId === userId);
}

/**
 * 对比前后两份服务端快照，推导需要播放的音效。
 * 纯函数：不读写 DOM / 音频上下文，方便单测与在经典桌/3D 间复用。
 *
 * 约定：
 * - 初始快照（prevState 为空）不发声，避免刷新/重连时补播整手牌。
 * - 只根据已确认的事实播放：新一手、下注额增长、弃牌、公共牌增加、
 *   行动者切换（过牌）以及轮到本人。
 * - 结算横幅到达时只播放一次结果音，不重复叠加其它提示。
 */
export function deriveTableSfx(
  prevState: PokerState | null,
  nextState: PokerState | null,
  prevMeta: TableSfxMeta,
  nextMeta: TableSfxMeta,
): TableSfxCue[] {
  const cues: TableSfxCue[] = [];

  // 结算结果由独立消息 poker:hand_result 到达；优先处理并结束本批次。
  if (nextMeta.result && nextMeta.result !== prevMeta.result) {
    const iWon = nextMeta.result.winners.some(
      (winner) => winner.userId === nextMeta.myUserId,
    );
    cues.push(iWon ? "win" : "end");
    return cues;
  }

  if (!prevState || !nextState) return cues;

  const newHand =
    nextState.handNumber !== prevState.handNumber ||
    (nextState.phase === "preflop" &&
      prevState.phase !== "preflop" &&
      (prevState.phase === "settled" || prevState.phase === "showdown"));

  if (newHand) {
    cues.push("deal");
    if (nextMeta.myTurn && !prevMeta.myTurn) cues.push("turn");
    return cues;
  }

  const boardUp =
    nextState.communityCards.length > prevState.communityCards.length;

  let foldedNow = false;
  let betRaised = false;
  let allInNow = false;
  for (const nextPlayer of nextState.players) {
    const prevPlayer = playerByUserId(prevState, nextPlayer.userId);
    if (!prevPlayer) continue;
    if (!prevPlayer.folded && nextPlayer.folded) foldedNow = true;
    if (nextPlayer.bet > prevPlayer.bet) {
      if (nextPlayer.allIn && !prevPlayer.allIn) allInNow = true;
      else betRaised = true;
    }
  }

  if (allInNow) cues.push("allin");
  else if (betRaised) cues.push("chips");
  if (foldedNow) cues.push("fold");
  if (boardUp) cues.push("flip");

  const activePhaseChanged = prevState.phase !== nextState.phase;
  const sameActivePhase =
    !activePhaseChanged &&
    ACTING_PHASES.has(prevState.phase) &&
    ACTING_PHASES.has(nextState.phase);

  // 行动者变化但底池/下注/公共牌都没变，且仍在同一行动街 → 过牌敲桌。
  if (
    sameActivePhase &&
    !allInNow &&
    !betRaised &&
    !foldedNow &&
    !boardUp &&
    nextState.pot === prevState.pot &&
    nextState.currentPlayerIndex !== prevState.currentPlayerIndex
  ) {
    cues.push("knock");
  }

  if (nextMeta.myTurn && !prevMeta.myTurn) {
    cues.push("turn");
  }

  return cues;
}
