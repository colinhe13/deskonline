import {
  seatShowsCardBacks,
  type PresentationSeat,
} from "../composables/useTablePresentation";
import { relativeSeatIndex, seatPose } from "./layout";
import type { Table3DCard, Table3DModel, Table3DSeat } from "./types";
import type { PledgedItemInPot } from "../stores/game";

export interface Table3DModelInput {
  roomId?: string;
  publicActions?: Table3DModel["publicActions"];
  seats: PresentationSeat[];
  maxPlayers: number;
  myUserId: string | null;
  mySeatIndex: number | null;
  pot: number;
  players?: ReadonlyArray<{
    userId: string;
    totalBet: number;
    cardsRevealed?: boolean;
    pledgedValue?: number;
    hasActed?: boolean;
  }>;
  phase: string;
  handNumber: number;
  communityCards: Table3DCard[];
  pledgedItems?: PledgedItemInPot[];
  settlement?: Table3DModel["settlement"] | null;
  isSeatSelectable(seat: {
    userId: string | null;
    pendingReservation?: unknown;
  }): boolean;
}

/**
 * 从已过滤的快照构出 3D 只读模型。
 * 关键约束：
 * - 只用快照里的牌值，绝不补造对手牌；
 * - 牌背判定复用 `seatShowsCardBacks`（授权牌面优先，空数组才补背）；
 * - 底池只镜像服务端数值，不累加 `bet`；
 * - 座位只按容量与本人座号映射，空位同样占位。
 */
export function buildTable3DModel(input: Table3DModelInput): Table3DModel {
  const maxPlayers = Math.max(1, Math.trunc(input.maxPlayers || 1));
  const mySeatIndex = input.mySeatIndex;
  const referenceSeat = mySeatIndex ?? 0;
  const byIndex = new Map<number, PresentationSeat>();
  for (const seat of input.seats) byIndex.set(seat.index, seat);
  const pledgedIds = new Set(
    (input.pledgedItems ?? []).map((item) => item.instanceId),
  );

  const seats: Table3DSeat[] = [];
  for (let seatIndex = 0; seatIndex < maxPlayers; seatIndex++) {
    const seat = byIndex.get(seatIndex);
    const relativeIndex = relativeSeatIndex(
      seatIndex,
      referenceSeat,
      maxPlayers,
    );
    const pose = seatPose(relativeIndex, maxPlayers);
    if (!seat) {
      seats.push({
        seatIndex,
        relativeIndex,
        pose,
        userId: null,
        username: null,
        chips: 0,
        bet: 0,
        folded: false,
        allIn: false,
        isDealer: false,
        isCurrent: false,
        isWinner: false,
        isMe: false,
        autoManaged: false,
        pendingLeave: false,
        reserved: false,
        cardBacks: 0,
        cards: [],
        selectable: false,
      });
      continue;
    }
    const isMe = !!seat.userId && seat.userId === input.myUserId;
    const player = input.players?.find((p) => p.userId === seat.userId);
    seats.push({
      seatIndex,
      connected: seat.connected,
      isSmallBlind: seat.isSmallBlind,
      isBigBlind: seat.isBigBlind,
      totalBet: player?.totalBet,
      pledgedValue: player?.pledgedValue,
      hasActed: player?.hasActed,
      relativeIndex,
      pose,
      userId: seat.userId,
      username: seat.username,
      chips: seat.chips,
      bet: seat.bet,
      folded: seat.folded,
      allIn: seat.allIn,
      isDealer: seat.isDealer,
      isCurrent: seat.isCurrent,
      isWinner:
        input.phase === "settled" &&
        (seat.isWinner ||
          !!input.settlement?.winners.some((w) => w.userId === seat.userId)),
      publicCards:
        !!player &&
        !!seat.cards.length &&
        (input.phase === "settled" || input.phase === "showdown") &&
        (!isMe || !!player.cardsRevealed),
      isMe,
      autoManaged: !!seat.autoManaged,
      pendingLeave: !!seat.pendingLeave,
      reserved: !!seat.pendingReservation,
      // 复用 A 的判定：只有“该补背且牌值为空”才画两张背。
      cardBacks:
        seatShowsCardBacks(seat) ||
        (input.phase === "settled" &&
          !!player &&
          !seat.folded &&
          !isMe &&
          seat.cards.length === 0)
          ? 2
          : 0,
      cards: seat.cards.map((card) => ({ rank: card.rank, suit: card.suit })),
      selectable: input.isSeatSelectable(seat),
      avatar: seat.avatar && { ...seat.avatar },
      equippedItems: (seat.equippedItems ?? [])
        .filter((item) => !pledgedIds.has(item.instanceId))
        .map((item) => ({ ...item })),
      isBroke: !!seat.isBroke,
      isAi: !!seat.isAi,
    });
  }

  const totalChipsPlusPot =
    seats.reduce((sum, seat) => sum + seat.chips, 0) +
    (input.phase === "settled" ? 0 : input.pot);

  return {
    maxPlayers,
    roomId: input.roomId,
    publicActions: input.publicActions,
    mySeatIndex,
    pot: input.pot,
    phase: input.phase,
    handNumber: input.handNumber,
    communityCards: input.communityCards.map((card) => ({
      rank: card.rank,
      suit: card.suit,
    })),
    seats,
    totalChipsPlusPot,
    settlement:
      input.phase === "settled" && input.settlement
        ? {
            winners: input.settlement.winners,
            refunds: input.settlement.refunds,
            itemSettlements: input.settlement.itemSettlements,
          }
        : undefined,
    myUserId: input.myUserId,
    pledgedItems: (input.pledgedItems ?? []).map((item) => ({ ...item })),
  };
}

/** 本人座位（无本人身份时返回 null，观战用中立机位）。 */
export function heroSeat(model: Table3DModel): Table3DSeat | null {
  if (model.mySeatIndex === null) return null;
  return (
    model.seats.find((seat) => seat.seatIndex === model.mySeatIndex) ?? null
  );
}

/** 本人底牌：仅当快照已授权时才有牌值，否则为空数组。 */
export function heroCards(model: Table3DModel): Table3DCard[] {
  const seat = heroSeat(model);
  return seat ? seat.cards : [];
}
