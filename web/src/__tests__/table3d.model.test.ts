// @vitest-environment happy-dom
import { reactive } from "vue";
import { describe, expect, it } from "vitest";
import {
  useTablePresentation,
  type TablePresentationSource,
} from "../composables/useTablePresentation";
import { buildTable3DModel, heroCards, heroSeat } from "../table3d/model";
import type { Table3DModel } from "../table3d/types";
import type {
  PokerCard,
  PokerPlayer,
  PokerState,
  RoomDetail,
  SeatInfo,
} from "../stores/game";

const K_S: PokerCard = { rank: "K", suit: "spades" };
const SEVEN_H: PokerCard = { rank: "7", suit: "hearts" };
const TWO_C: PokerCard = { rank: "2", suit: "clubs" };
const A_D: PokerCard = { rank: "A", suit: "diamonds" };

const NAMES = ["me", "小夏", "阿哲", "Leon"];

function makeSeat(index: number, userId: string | null): SeatInfo {
  return {
    index,
    userId,
    username: userId,
    chips: 0,
    buyIn: 0,
    connected: true,
    autoManaged: false,
    confirmed: true,
  };
}

interface StepInput {
  pot: number;
  chips: Record<string, number>;
  bets?: Record<string, number>;
  folded?: string[];
  currentSeat: number;
  phase?: string;
  community?: PokerCard[];
  dealerSeat?: number;
}

function modelFor(input: StepInput): Table3DModel {
  const room: RoomDetail = {
    id: "r-b",
    hostId: "me",
    playerCount: 4,
    confirmedCount: 4,
    maxPlayers: 4,
    smallBlind: 1,
    bigBlind: 2,
    minBuyIn: 150,
    maxBuyIn: 750,
    status: "playing",
    seats: NAMES.map((name, index) => makeSeat(index, name)),
    spectators: [],
    pendingSeatReservations: [],
  };
  const players: PokerPlayer[] = NAMES.map((name, seatIndex) => ({
    userId: name,
    username: name,
    seatIndex,
    chips: input.chips[name],
    bet: input.bets?.[name] ?? 0,
    totalBet: (input.bets?.[name] ?? 0) + 100,
    folded: !!input.folded?.includes(name),
    allIn: false,
    // 已过滤快照：只有本人有牌值，其他人一律空数组。
    cards:
      name === "me"
        ? [
            { rank: "A", suit: "spades" },
            { rank: "K", suit: "hearts" },
          ]
        : [],
    isDealer: seatIndex === (input.dealerSeat ?? 0),
    isSmallBlind: seatIndex === 1,
    isBigBlind: seatIndex === 2,
  }));
  const pokerState: PokerState = {
    phase: input.phase ?? "flop",
    communityCards: input.community ?? [K_S, SEVEN_H, TWO_C],
    pot: input.pot,
    players,
    currentPlayerIndex: input.currentSeat,
    dealerIndex: input.dealerSeat ?? 0,
    smallBlind: 1,
    bigBlind: 2,
    currentBet: 0,
    minRaise: 2,
    handNumber: 21,
  };
  const source = reactive({
    room,
    pokerState,
    myUserId: "me",
    handResult: null,
    isViewerHost: false,
  }) as TablePresentationSource;
  const { mergedSeats, isSeatSelectable } = useTablePresentation(source);
  return buildTable3DModel({
    seats: mergedSeats.value,
    maxPlayers: room.maxPlayers,
    myUserId: "me",
    mySeatIndex: 0,
    pot: pokerState.pot,
    phase: pokerState.phase,
    handNumber: pokerState.handNumber,
    communityCards: pokerState.communityCards,
    isSeatSelectable,
  });
}

interface Snapshot {
  pot: number;
  chips: Record<string, number>;
  bets: Record<string, number>;
  folded: string[];
  currentSeat: number;
  phase: string;
  community: PokerCard[];
}

const INITIAL: Snapshot = {
  pot: 400,
  chips: { me: 2000, 小夏: 1960, 阿哲: 2480, Leon: 1620 },
  bets: { me: 0, 小夏: 0, 阿哲: 0, Leon: 0 },
  folded: [],
  currentSeat: 1,
  phase: "flop",
  community: [K_S, SEVEN_H, TWO_C],
};

/** §8.1 六步牌例：每一步都是完整快照，3D 只做静态呈现。 */
const CHAIN: { step: string; snapshot: Snapshot }[] = [
  { step: "初始 400", snapshot: INITIAL },
  {
    step: "小夏过牌",
    snapshot: { ...INITIAL, currentSeat: 2 },
  },
  {
    step: "阿哲下注 100 → 500",
    snapshot: {
      ...INITIAL,
      pot: 500,
      chips: { ...INITIAL.chips, 阿哲: 2380 },
      bets: { ...INITIAL.bets, 阿哲: 100 },
      currentSeat: 3,
    },
  },
  {
    step: "Leon 弃牌 → 500",
    snapshot: {
      ...INITIAL,
      pot: 500,
      chips: { ...INITIAL.chips, 阿哲: 2380 },
      bets: { ...INITIAL.bets, 阿哲: 100 },
      folded: ["Leon"],
      currentSeat: 0,
    },
  },
  {
    step: "本人看牌再跟注 100 → 600",
    snapshot: {
      ...INITIAL,
      pot: 600,
      chips: { ...INITIAL.chips, 阿哲: 2380, me: 1900 },
      bets: { ...INITIAL.bets, 阿哲: 100, me: 100 },
      folded: ["Leon"],
      currentSeat: 1,
    },
  },
  {
    step: "小夏跟注转牌 → 700",
    snapshot: {
      ...INITIAL,
      pot: 700,
      chips: { ...INITIAL.chips, 阿哲: 2380, me: 1900, 小夏: 1860 },
      bets: { me: 0, 小夏: 0, 阿哲: 0, Leon: 0 },
      folded: ["Leon"],
      currentSeat: 1,
      phase: "turn",
      community: [K_S, SEVEN_H, TWO_C, A_D],
    },
  },
];

function seatOf(model: Table3DModel, seatIndex: number) {
  const seat = model.seats.find((item) => item.seatIndex === seatIndex);
  if (!seat) throw new Error(`缺少 ${seatIndex} 号座`);
  return seat;
}

function totalChips(model: Table3DModel): number {
  return model.seats.reduce((sum, seat) => sum + seat.chips, 0);
}

describe("B §8.1 四人牌例：底池 400→500→600→700，合计恒为 8460", () => {
  it("六步底池与余额逐项正确", () => {
    const expected = [400, 400, 500, 500, 600, 700];
    CHAIN.forEach((entry, index) => {
      const model = modelFor(entry.snapshot);
      expect(model.pot, entry.step).toBe(expected[index]);
      expect(model.pot, entry.step).toBe(entry.snapshot.pot);
      for (const name of NAMES) {
        const seat = seatOf(model, NAMES.indexOf(name));
        expect(seat.chips, `${entry.step} · ${name}`).toBe(
          entry.snapshot.chips[name],
        );
      }
    });
  });

  it("每一步都满足 四人余额和 + 底池 = 8460", () => {
    for (const entry of CHAIN) {
      const model = modelFor(entry.snapshot);
      expect(model.totalChipsPlusPot, entry.step).toBe(8460);
      expect(totalChips(model) + model.pot, entry.step).toBe(8460);
    }
  });

  it("底池只镜像服务端数值：本轮下注不重复累加", () => {
    const withBets = modelFor({
      ...INITIAL,
      pot: 500,
      chips: { ...INITIAL.chips, 阿哲: 2380 },
      bets: { me: 0, 小夏: 0, 阿哲: 100, Leon: 0 },
    });
    expect(withBets.pot).toBe(500);
    // 若客户端把 bet 再加一次，就会变成 600 —— 这里必须仍是 500。
    expect(withBets.pot).not.toBe(600);
    // 重复同一份快照不改变底池。
    const again = modelFor({
      ...INITIAL,
      pot: 500,
      chips: { ...INITIAL.chips, 阿哲: 2380 },
      bets: { me: 0, 小夏: 0, 阿哲: 100, Leon: 0 },
    });
    expect(again.pot).toBe(500);
  });

  it("他人只有牌背、弃牌后牌背消失，本人底牌始终只有真实牌值", () => {
    const initial = modelFor(INITIAL);
    for (const seatIndex of [1, 2, 3]) {
      const seat = seatOf(initial, seatIndex);
      expect(seat.cards).toEqual([]);
      expect(seat.cardBacks).toBe(2);
    }
    const me = heroSeat(initial);
    expect(me?.seatIndex).toBe(0);
    expect(heroCards(initial)).toEqual([
      { rank: "A", suit: "spades" },
      { rank: "K", suit: "hearts" },
    ]);
    // 本人牌面已授权 → 不叠加牌背。
    expect(me?.cardBacks).toBe(0);

    const folded = modelFor({
      ...INITIAL,
      folded: ["Leon"],
      pot: 500,
      chips: { ...INITIAL.chips, 阿哲: 2380 },
      bets: { ...INITIAL.bets, 阿哲: 100 },
    });
    const leon = seatOf(folded, 3);
    expect(leon.folded).toBe(true);
    expect(leon.cards).toEqual([]);
    expect(leon.cardBacks).toBe(0);
  });

  it("行动标记按本手名单取到 userId 再比座位（不是按下标当座号）", () => {
    const initial = modelFor(INITIAL);
    const current = initial.seats.filter((seat) => seat.isCurrent);
    expect(current.map((seat) => seat.seatIndex)).toEqual([1]);
    expect(seatOf(initial, 1).userId).toBe("小夏");

    const toHero = modelFor({
      ...INITIAL,
      folded: ["Leon"],
      pot: 500,
      currentSeat: 0,
    });
    expect(
      toHero.seats.filter((seat) => seat.isCurrent).map((s) => s.seatIndex),
    ).toEqual([0]);
  });

  it("转牌翻开第 4 张，本轮下注清零，底池仍为 700（不能变 1000）", () => {
    const turn = modelFor(CHAIN[5].snapshot);
    expect(turn.phase).toBe("turn");
    expect(turn.communityCards).toHaveLength(4);
    expect(turn.communityCards[3]).toEqual(A_D);
    expect(turn.pot).toBe(700);
    expect(turn.pot).not.toBe(1000);
    for (const seat of turn.seats) expect(seat.bet).toBe(0);
  });
});

describe("B 九座稀疏快照与空位占位", () => {
  it("九座仅 0/3/5/8 在座、本人坐 8 号：相对序号与座位朝向正确", () => {
    const seats: SeatInfo[] = Array.from({ length: 9 }, (_, index) =>
      makeSeat(index, null),
    );
    const occupants: Record<number, string> = {
      0: "p0",
      3: "p3",
      5: "p5",
      8: "me",
    };
    for (const [index, userId] of Object.entries(occupants)) {
      seats[Number(index)] = makeSeat(Number(index), userId);
    }
    const room: RoomDetail = {
      id: "r9",
      hostId: "me",
      playerCount: 4,
      confirmedCount: 4,
      maxPlayers: 9,
      smallBlind: 1,
      bigBlind: 2,
      minBuyIn: 150,
      maxBuyIn: 750,
      status: "flop",
      seats,
      spectators: [],
      pendingSeatReservations: [
        { userId: "res", username: "预约人", seatIndex: 7, status: "pending" },
      ],
    } as unknown as RoomDetail;
    const source = reactive({
      room,
      pokerState: null,
      myUserId: "me",
      handResult: null,
      isViewerHost: false,
    }) as TablePresentationSource;
    const { mergedSeats, isSeatSelectable } = useTablePresentation(source);
    const model = buildTable3DModel({
      seats: mergedSeats.value,
      maxPlayers: 9,
      myUserId: "me",
      mySeatIndex: 8,
      pot: 0,
      phase: "waiting",
      handNumber: 0,
      communityCards: [],
      isSeatSelectable,
    });

    expect(model.seats).toHaveLength(9);
    // 本人 8 号座在近端（相对 0），0 号座相对 1。
    expect(seatOf(model, 8).relativeIndex).toBe(0);
    expect(seatOf(model, 8).isMe).toBe(true);
    expect(seatOf(model, 0).relativeIndex).toBe(1);
    // 空位仍然占位（相对序号 2/3/4 等），且预约位被标记。
    expect(seatOf(model, 1).userId).toBeNull();
    expect(seatOf(model, 1).relativeIndex).toBe(2);
    expect(seatOf(model, 7).reserved).toBe(true);
    // 座位编号不因相机或在线人数变化。
    expect(model.seats.map((seat) => seat.seatIndex)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8,
    ]);
  });
});
