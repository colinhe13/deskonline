export type Suit = "hearts" | "diamonds" | "clubs" | "spades";
export type Rank =
  "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "10" | "J" | "Q" | "K" | "A";

export interface Card {
  suit: Suit;
  rank: Rank;
}

export type GamePhase =
  "preflop" | "flop" | "turn" | "river" | "showdown" | "settled";

export type PlayerActionType = "fold" | "check" | "call" | "raise" | "allin";

export type StructuredActionType = PlayerActionType | "blind";

// Machine-readable record of one public action, used for opponent profiling.
// Must never contain hole cards or any private information.
export interface StructuredAction {
  street: "preflop" | "flop" | "turn" | "river";
  userId: string;
  action: StructuredActionType;
  amount: number;
  // Internal only. A server-initiated decision is not a style sample.
  forced?: true;
}

export interface ActionOption {
  type: PlayerActionType;
  amount?: number;
  min?: number;
  max?: number;
}

export interface PledgedItemInput {
  instanceId: string;
  itemId: string;
  name: string;
  icon: string;
  slot: string;
  value: number;
  originalOwnerId?: string | null;
  originalOwnerName?: string;
}

export interface PledgedItemInPot extends PledgedItemInput {
  pledgedByUserId: string;
  pledgedByUsername: string;
  street: "preflop" | "flop" | "turn" | "river";
}

export type ItemSettlementAction = "return" | "transfer" | "liquidate";

export type ItemSettlementReason =
  | "fold_win"
  | "showdown_win"
  | "uncalled_refund"
  | "split_pot"
  | "short_pot";

export interface ItemSettlement {
  instanceId: string;
  itemId: string;
  name: string;
  icon: string;
  value: number;
  fromUserId: string;
  toUserId: string | null;
  action: ItemSettlementAction;
  reason: ItemSettlementReason;
  originalOwnerId?: string | null;
  originalOwnerName?: string;
  reclaimed?: boolean;
}

export interface PlayerState {
  userId: string;
  username: string;
  seatIndex: number;
  chips: number;
  bet: number;
  totalBet: number;
  pledgedValue: number;
  folded: boolean;
  allIn: boolean;
  hasActed: boolean;
  cards: Card[];
  isDealer: boolean;
  isSmallBlind: boolean;
  isBigBlind: boolean;
  // Whether this player's cards are public to everyone after the hand settles.
  cardsRevealed: boolean;
  // True for AI-driven seats; lets clients render the AI badge during a hand.
  isAi?: boolean;
}

export interface SidePot {
  amount: number;
  eligible: string[];
  // Per-player contributions to this layer; lets settlement refund pots whose
  // eligible players all folded instead of letting chips vanish.
  contributions: Record<string, number>;
}

export interface PublicSettlement {
  winners: { userId: string; amount: number }[];
  // 未跟注的部分原路退回，单独列出，不算赢得的筹码。
  refunds: { userId: string; amount: number }[];
  itemSettlements?: ItemSettlement[];
}

export interface GameState {
  phase: GamePhase;
  communityCards: Card[];
  pot: number;
  sidePots: SidePot[];
  players: PlayerState[];
  currentPlayerIndex: number;
  dealerIndex: number;
  smallBlind: number;
  bigBlind: number;
  currentBet: number;
  minRaise: number;
  handNumber: number;
  pledgedItems: PledgedItemInPot[];
  // Human-readable log of public events (blinds, actions, phase changes).
  // Used as the GTO decision history; contains no private information.
  actionLog: string[];
  /** 结算后的公开分配随快照保留，用于重连、主动亮牌和关闭提示后的牌桌。 */
  settlement?: PublicSettlement;
  // 本手的公开动作，保留玩家实际选择（统计用的跟注可能是短码全下）。
  publicActions?: Array<
    Omit<StructuredAction, "action" | "forced"> & {
      action: StructuredActionType | "pledge" | "bet";
      streetTotal: number;
    }
  >;
}

export enum HandRank {
  HighCard = 0,
  OnePair = 1,
  TwoPair = 2,
  ThreeOfAKind = 3,
  Straight = 4,
  Flush = 5,
  FullHouse = 6,
  FourOfAKind = 7,
  StraightFlush = 8,
  RoyalFlush = 9,
}

export interface HandResult {
  rank: HandRank;
  bestCards: Card[];
  kickers: number[];
}
