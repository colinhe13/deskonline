import { defineStore } from "pinia";
import { ref, computed } from "vue";
import type { Avatar, EquippedItemView } from "./economy";

export interface SeatInfo {
  index: number;
  userId: string | null;
  username: string | null;
  chips: number;
  buyIn: number;
  connected: boolean;
  autoManaged: boolean;
  confirmed: boolean;
  isAi?: boolean;
  pendingLeave?: boolean;
  avatar?: Avatar;
  equippedItems?: EquippedItemView[];
  isBroke?: boolean;
}

export interface SpectatorInfo {
  userId: string;
  username: string;
}

export interface PendingSeatReservationInfo {
  userId: string;
  username: string;
  seatIndex: number;
  status: "pending";
}

export interface AiAccountOption {
  username: string;
  /** 难度星级：选择器仅以星星数量展示。 */
  difficultyStars: number;
  available: boolean;
}

export interface RoomDetail {
  id: string;
  hostId: string | null;
  playerCount: number;
  confirmedCount: number;
  maxPlayers: number;
  smallBlind: number;
  bigBlind: number;
  minBuyIn: number;
  maxBuyIn: number;
  status: string;
  autoResume?: boolean;
  pendingSeatReservationCount?: number;
  seats: SeatInfo[];
  spectators: SpectatorInfo[];
  pendingSeatReservations: PendingSeatReservationInfo[];
}

export interface PokerCard {
  rank: string;
  suit: string;
}

export interface PledgedItemInPot {
  instanceId: string;
  itemId: string;
  name: string;
  icon: string;
  slot: string;
  value: number;
  pledgedByUserId: string;
  pledgedByUsername: string;
  street: string;
  originalOwnerId?: string | null;
  originalOwnerName?: string;
}

export interface ItemSettlement {
  instanceId: string;
  itemId: string;
  name: string;
  icon: string;
  value: number;
  fromUserId: string;
  toUserId: string | null;
  action: "return" | "transfer" | "liquidate";
  reason: string;
  originalOwnerId?: string | null;
  originalOwnerName?: string;
  reclaimed?: boolean;
}

export interface PokerPlayer {
  userId: string;
  username: string;
  seatIndex: number;
  chips: number;
  bet: number;
  totalBet: number;
  pledgedValue?: number;
  folded: boolean;
  allIn: boolean;
  cards: PokerCard[];
  cardsRevealed?: boolean;
  isDealer: boolean;
  isSmallBlind: boolean;
  isBigBlind: boolean;
  isAi?: boolean;
}

export interface PublicAction {
  userId: string;
  street: string;
  action:
    "fold" | "check" | "raise" | "call" | "allin" | "pledge" | "blind" | "bet";
  amount: number;
  streetTotal: number;
}

export interface PokerState {
  settlement?: Pick<HandResultInfo, "winners" | "refunds" | "itemSettlements">;
  publicActions?: PublicAction[];
  phase: string;
  communityCards: PokerCard[];
  pot: number;
  players: PokerPlayer[];
  currentPlayerIndex: number;
  dealerIndex: number;
  smallBlind: number;
  bigBlind: number;
  currentBet: number;
  minRaise: number;
  handNumber: number;
  pledgedItems?: PledgedItemInPot[];
}

export interface ActionOption {
  type: string;
  amount?: number;
  min?: number;
  max?: number;
}

export interface HandResultInfo {
  winners: { userId: string; amount: number }[];
  refunds?: { userId: string; amount: number }[];
  showdownCards: Record<string, PokerCard[]>;
  handNames: Record<string, string>;
  reason: "fold" | "showdown";
  displayMs?: number;
  itemSettlements?: ItemSettlement[];
}

export const useGameStore = defineStore("game", () => {
  const room = ref<RoomDetail | null>(null);
  const pokerState = ref<PokerState | null>(null);
  const availableActions = ref<ActionOption[]>([]);
  const handResult = ref<HandResultInfo | null>(null);
  const myUserId = ref<string | null>(null);
  const aiOptions = ref<AiAccountOption[]>([]);

  const isSpectator = computed(
    () =>
      !!myUserId.value &&
      !!room.value?.spectators?.some((s) => s.userId === myUserId.value),
  );

  const myPendingSeatReservation = computed(() =>
    room.value?.pendingSeatReservations?.find(
      (reservation) => reservation.userId === myUserId.value,
    ),
  );

  const mySeat = computed(() =>
    room.value?.seats.find((seat) => seat.userId === myUserId.value),
  );

  const isMyTurn = computed(
    () =>
      room.value?.status === "playing" &&
      !isSpectator.value &&
      !!mySeat.value?.connected &&
      !mySeat.value?.autoManaged &&
      availableActions.value.length > 0 &&
      !pokerState.value?.players.find(
        (p) => p.userId === myUserId.value && (p.folded || p.allIn),
      ) &&
      !["showdown", "settled"].includes(pokerState.value?.phase ?? ""),
  );

  const currentPlayer = computed(() => {
    if (!pokerState.value) return null;
    return (
      pokerState.value.players[pokerState.value.currentPlayerIndex] || null
    );
  });

  function setRoom(newRoom: RoomDetail | null) {
    room.value = newRoom;
    if (!newRoom) {
      pokerState.value = null;
      availableActions.value = [];
      handResult.value = null;
      aiOptions.value = [];
    }
  }

  function setPokerState(state: PokerState, actions: ActionOption[]) {
    pokerState.value = state;
    availableActions.value = actions;
  }

  function setHandResult(result: HandResultInfo | null) {
    handResult.value = result;
  }

  function setMyUserId(id: string | null) {
    myUserId.value = id;
  }

  function setAiOptions(options: AiAccountOption[]) {
    aiOptions.value = options;
  }

  return {
    room,
    pokerState,
    availableActions,
    handResult,
    myUserId,
    aiOptions,
    isSpectator,
    myPendingSeatReservation,
    mySeat,
    isMyTurn,
    currentPlayer,
    setRoom,
    setPokerState,
    setHandResult,
    setMyUserId,
    setAiOptions,
  };
});
