import { computed } from "vue";
import type {
  HandResultInfo,
  PendingSeatReservationInfo,
  PokerCard,
  PokerPlayer,
  PokerState,
  RoomDetail,
  SeatInfo,
} from "../stores/game";

/**
 * 桌面展示层的只读数据源。传入组件 props（或测试里的 reactive 对象）即可，
 * 这里不做任何网络、订阅或房间操作。
 */
export interface TablePresentationSource {
  room: RoomDetail | null;
  pokerState: PokerState | null;
  myUserId: string | null;
  handResult: HandResultInfo | null;
  /** 在座玩家（可添加/移除 AI、等待中可移座）——空位可点性用。 */
  canManageAi?: boolean;
}

/** 座位合并后的展示模型：房间名单（座位）与本手名单（players）只做读时合并。 */
export interface PresentationSeat extends SeatInfo {
  bet: number;
  folded: boolean;
  allIn: boolean;
  isDealer: boolean;
  isSmallBlind?: boolean;
  isBigBlind?: boolean;
  cards: PokerCard[];
  /** 在手且未弃牌：只表示“该补牌背”，真正的牌背渲染还要求牌值未被授权下发。 */
  showBacks: boolean;
  pendingReservation?: PendingSeatReservationInfo;
  isMe: boolean;
  isHost: boolean;
  isCurrent: boolean;
  isWinner: boolean;
}

/**
 * 手牌渲染判定：授权牌面优先。只有“该补牌背”且牌值为空数组时才补两张牌背，
 * 已下发的牌面永远按真实牌值展示（本人已授权牌面不得退化成牌背）。
 */
export function seatShowsCardBacks(seat: {
  showBacks?: boolean;
  cards: readonly unknown[];
}): boolean {
  return !!seat.showBacks && seat.cards.length === 0;
}

export function useTablePresentation(source: TablePresentationSource) {
  const isViewerSpectator = computed(
    () =>
      !!source.myUserId &&
      !!source.room?.spectators?.some((s) => s.userId === source.myUserId),
  );

  const canMoveSeats = computed(
    () =>
      !!source.myUserId &&
      !source.room?.pendingSeatReservations?.some(
        (reservation) => reservation.userId === source.myUserId,
      ) &&
      ((source.room?.status === "waiting" &&
        (!!source.room?.seats.some((s) => s.userId === source.myUserId) ||
          isViewerSpectator.value)) ||
        (source.room?.status === "playing" && isViewerSpectator.value)),
  );

  const isHandActive = computed(
    () => !!source.pokerState && source.pokerState.phase !== "settled",
  );

  const ACTING_PHASES = new Set(["preflop", "flop", "turn", "river"]);

  // currentPlayerIndex 是 players 数组下标，不是座位号：必须先取到该玩家的
  // userId 再和座位比对（九座里 players[1] 可能是 3 号座）。
  // 结算/摊牌阶段不再标记行动者，已弃牌玩家也不显示“思考中”。
  function isCurrentSeat(seat: { userId: string | null }): boolean {
    if (!source.pokerState) return false;
    if (!ACTING_PHASES.has(source.pokerState.phase)) return false;
    const current =
      source.pokerState.players[source.pokerState.currentPlayerIndex];
    return (
      current?.userId === seat.userId && seat.userId !== null && !current.folded
    );
  }

  function isWinnerSeat(seat: { userId: string | null }): boolean {
    if (!source.handResult || !seat.userId) return false;
    return source.handResult.winners.some((w) => w.userId === seat.userId);
  }

  // 只按 userId 匹配本手名单：旧包缺 seatIndex、同座换人、同人换座都不会
  // 把别人的牌、筹码或行动标记挪到这张座位上。
  function findPlayer(seat: SeatInfo): PokerPlayer | undefined {
    return source.pokerState?.players.find((p) => p.userId === seat.userId);
  }

  const mergedSeats = computed<PresentationSeat[]>(() => {
    const seats = source.room?.seats || [];
    const handActive = isHandActive.value;
    return seats.map((seat) => {
      const player = findPlayer(seat);
      const pendingReservation = source.room?.pendingSeatReservations?.find(
        (reservation) => reservation.seatIndex === seat.index,
      );
      return {
        ...seat,
        pendingReservation,
        chips: player ? player.chips : seat.chips,
        bet: player?.bet || 0,
        folded: player?.folded || false,
        allIn: player?.allIn || false,
        isDealer: player?.isDealer || false,
        isSmallBlind: player?.isSmallBlind || false,
        isBigBlind: player?.isBigBlind || false,
        cards: player?.cards || [],
        showBacks: handActive && !!player && !player.folded,
        equippedItems: seat.equippedItems ?? [],
        isBroke: !!seat.isBroke,
        isMe: seat.userId === source.myUserId,
        isHost: seat.userId === source.room?.hostId,
        isCurrent: isCurrentSeat(seat),
        isWinner: isWinnerSeat(seat),
      };
    });
  });

  /** 空位是否可点：无人在座、无待入座预约，且本人有移座/入座权限或在座可添加 AI。 */
  function isSeatSelectable(seat: {
    userId: string | null;
    pendingReservation?: PendingSeatReservationInfo;
  }): boolean {
    return (
      !seat.userId &&
      !seat.pendingReservation &&
      (canMoveSeats.value || !!source.canManageAi)
    );
  }

  return {
    isHandActive,
    isViewerSpectator,
    canMoveSeats,
    mergedSeats,
    isCurrentSeat,
    isWinnerSeat,
    isSeatSelectable,
  };
}
