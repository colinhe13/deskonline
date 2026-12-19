// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { nextTick, reactive } from "vue";
import { mount } from "@vue/test-utils";
import PlayerSeat from "../components/table/PlayerSeat.vue";
import { portraits, portraitPosition } from "../components/common/portrait";
import PokerTable from "../components/table/PokerTable.vue";
import {
  seatShowsCardBacks,
  useTablePresentation,
  type PresentationSeat,
  type TablePresentationSource,
} from "../composables/useTablePresentation";
import type {
  HandResultInfo,
  PokerPlayer,
  PokerState,
  RoomDetail,
  SeatInfo,
} from "../stores/game";

type Occupant = Partial<SeatInfo> & { userId: string };

function makeSeat(index: number): SeatInfo {
  return {
    index,
    userId: null,
    username: null,
    chips: 0,
    buyIn: 0,
    connected: true,
    autoManaged: false,
    confirmed: true,
  };
}

function roomWith(
  maxPlayers: number,
  occupants: Record<number, Occupant>,
  overrides: Partial<RoomDetail> = {},
): RoomDetail {
  const seats = Array.from({ length: maxPlayers }, (_, index) =>
    makeSeat(index),
  );
  for (const [key, occupant] of Object.entries(occupants)) {
    const index = Number(key);
    seats[index] = { ...seats[index], ...occupant, index };
  }
  const count = Object.keys(occupants).length;
  return {
    id: "r1",
    hostId: "host",
    playerCount: count,
    confirmedCount: count,
    maxPlayers,
    smallBlind: 1,
    bigBlind: 2,
    minBuyIn: 150,
    maxBuyIn: 750,
    status: "playing",
    seats,
    spectators: [],
    pendingSeatReservations: [],
    ...overrides,
  };
}

function makePlayer(
  overrides: Partial<PokerPlayer> & { userId: string },
): PokerPlayer {
  return {
    username: overrides.userId,
    seatIndex: 0,
    chips: 100,
    bet: 0,
    totalBet: 0,
    folded: false,
    allIn: false,
    cards: [],
    isDealer: false,
    isSmallBlind: false,
    isBigBlind: false,
    ...overrides,
  };
}

function makeState(
  players: PokerPlayer[],
  overrides: Partial<PokerState> = {},
): PokerState {
  return {
    phase: "flop",
    communityCards: [],
    pot: 100,
    players,
    currentPlayerIndex: 0,
    dealerIndex: 0,
    smallBlind: 1,
    bigBlind: 2,
    currentBet: 0,
    minRaise: 2,
    handNumber: 7,
    ...overrides,
  };
}

function source(
  overrides: Partial<TablePresentationSource>,
): TablePresentationSource {
  return reactive({
    room: null,
    pokerState: null,
    myUserId: null,
    handResult: null,
    ...overrides,
  }) as TablePresentationSource;
}

function seatBy(seats: PresentationSeat[], index: number): PresentationSeat {
  const seat = seats.find((s) => s.index === index);
  if (!seat) throw new Error(`缺少 ${index} 号座位`);
  return seat;
}

function currentSeatIndexes(seats: PresentationSeat[]): number[] {
  return seats.filter((s) => s.isCurrent).map((s) => s.index);
}

function renderSeat(seat: PresentationSeat) {
  return mount(PlayerSeat, {
    props: {
      seat,
      isHost: seat.isHost,
      isMe: seat.isMe,
      isCurrent: seat.isCurrent,
      isWinner: seat.isWinner,
    },
  });
}

function rankEntries(html: string): string[] {
  return [...html.matchAll(/class="card-rank">([^<]*)</g)].map((m) => m[1]);
}

function backCount(html: string): number {
  return (html.match(/card-face-down/g) ?? []).length;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("A1 座位合并：九座/换人/换座/旧包", () => {
  it("players 下标不是座位号：players[1] 是 3 号座时行动标记落在 3 号座", () => {
    const room = roomWith(9, {
      0: { userId: "u0" },
      3: { userId: "u3" },
      5: { userId: "u5" },
      8: { userId: "u8" },
    });
    const players = [
      makePlayer({ userId: "u8", seatIndex: 8 }),
      makePlayer({ userId: "u3", seatIndex: 3 }),
      makePlayer({ userId: "u0", seatIndex: 0 }),
      makePlayer({ userId: "u5", seatIndex: 5 }),
    ];
    // 夹具前提：本手名单里的下标 1 指向 3 号座。
    expect(players[1].seatIndex).toBe(3);

    const { mergedSeats } = useTablePresentation(
      source({
        room,
        pokerState: makeState(players, { currentPlayerIndex: 1 }),
        myUserId: "u3",
      }),
    );

    expect(mergedSeats.value).toHaveLength(9);
    expect(currentSeatIndexes(mergedSeats.value)).toEqual([3]);
    expect(seatBy(mergedSeats.value, 1).isCurrent).toBe(false);
    expect(seatBy(mergedSeats.value, 3).isMe).toBe(true);
    expect(seatBy(mergedSeats.value, 5).isMe).toBe(false);
  });

  it("同座换人：旧玩家的牌/下注/行动不继承到新玩家", () => {
    const room = roomWith(9, {
      0: { userId: "host" },
      3: { userId: "newcomer", chips: 40 },
    });
    const players = [
      // 旧包残留：同一座位号上一位玩家仍带着牌和下注。
      makePlayer({
        userId: "departed",
        seatIndex: 3,
        chips: 900,
        bet: 50,
        cards: [{ rank: "A", suit: "spades" }],
      }),
      makePlayer({ userId: "newcomer", seatIndex: 3, chips: 120 }),
    ];

    const { mergedSeats } = useTablePresentation(
      source({
        room,
        pokerState: makeState(players, { currentPlayerIndex: 0 }),
        myUserId: "host",
      }),
    );

    const seat3 = seatBy(mergedSeats.value, 3);
    expect(seat3.userId).toBe("newcomer");
    expect(seat3.cards).toEqual([]);
    expect(seat3.bet).toBe(0);
    expect(seat3.chips).toBe(120);
    // 行动标记指向旧玩家时，不能落到接手该座位的新玩家身上。
    expect(currentSeatIndexes(mergedSeats.value)).toEqual([]);
  });

  it("同人换座：牌与筹码跟着 userId 走，旧座位不残留", () => {
    const room = roomWith(9, {
      0: { userId: "host" },
      5: { userId: "mover" },
    });
    const players = [
      makePlayer({
        userId: "mover",
        seatIndex: 5,
        chips: 321,
        bet: 7,
        cards: [{ rank: "K", suit: "hearts" }],
      }),
    ];

    const { mergedSeats } = useTablePresentation(
      source({ room, pokerState: makeState(players), myUserId: "host" }),
    );

    const seat5 = seatBy(mergedSeats.value, 5);
    expect(seat5.chips).toBe(321);
    expect(seat5.bet).toBe(7);
    expect(seat5.cards).toHaveLength(1);
    const seat3 = seatBy(mergedSeats.value, 3);
    expect(seat3.chips).toBe(0);
    expect(seat3.bet).toBe(0);
    expect(seat3.cards).toEqual([]);
  });

  it("兼容旧包：缺 seatIndex 或 seatIndex 与实座冲突时仍按 userId 匹配", () => {
    const room = roomWith(9, {
      0: { userId: "host" },
      5: { userId: "legacy" },
    });
    for (const seatIndex of [undefined, 0]) {
      const player = makePlayer({
        userId: "legacy",
        seatIndex: 0,
        chips: 77,
        bet: 9,
        cards: [{ rank: "Q", suit: "clubs" }],
      });
      if (seatIndex === undefined) {
        delete (player as Partial<PokerPlayer>).seatIndex;
      }
      const { mergedSeats } = useTablePresentation(
        source({ room, pokerState: makeState([player]), myUserId: "host" }),
      );
      const seat5 = seatBy(mergedSeats.value, 5);
      expect(seat5.cards).toHaveLength(1);
      expect(seat5.bet).toBe(9);
      expect(seat5.chips).toBe(77);
      // 冲突的 seatIndex=0 不把牌挪到（空的）0 号座。
      expect(seatBy(mergedSeats.value, 0).userId).toBe("host");
      expect(seatBy(mergedSeats.value, 0).cards).toEqual([]);
    }
  });

  it("庄家、赢家、托管与本手后离场标记透传", () => {
    const room = roomWith(9, {
      0: { userId: "host" },
      3: {
        userId: "ai1",
        isAi: true,
        autoManaged: true,
        pendingLeave: true,
      },
      5: { userId: "u5" },
    });
    const handResult: HandResultInfo = {
      winners: [{ userId: "u5", amount: 300 }],
      showdownCards: {},
      handNames: { u5: "一对 A" },
      reason: "showdown",
    };
    const players = [
      makePlayer({ userId: "host", seatIndex: 0, isDealer: true }),
      makePlayer({ userId: "ai1", seatIndex: 3 }),
      makePlayer({ userId: "u5", seatIndex: 5 }),
    ];

    const { mergedSeats } = useTablePresentation(
      source({
        room,
        pokerState: makeState(players),
        handResult,
        myUserId: "host",
        canManageAi: true,
      }),
    );

    expect(seatBy(mergedSeats.value, 0).isDealer).toBe(true);
    expect(seatBy(mergedSeats.value, 5).isWinner).toBe(true);
    expect(seatBy(mergedSeats.value, 0).isWinner).toBe(false);
    const aiSeat = seatBy(mergedSeats.value, 3);
    expect(aiSeat.autoManaged).toBe(true);
    expect(aiSeat.pendingLeave).toBe(true);
    expect(aiSeat.isAi).toBe(true);
    expect(aiSeat.isCurrent).toBe(false);
  });
});

describe("A1 空位可点性（与经典桌点击判断同源）", () => {
  const reservedRoom = roomWith(
    9,
    { 0: { userId: "host" }, 3: { userId: "other" } },
    {
      status: "waiting",
      pendingSeatReservations: [
        { userId: "other", username: "other", seatIndex: 5, status: "pending" },
      ],
    },
  );

  function selectable(
    options: {
      room?: RoomDetail;
      myUserId: string | null;
      canManageAi?: boolean;
    },
    seatIndex: number,
  ): boolean {
    const { mergedSeats, isSeatSelectable } = useTablePresentation(
      source({
        room: options.room ?? reservedRoom,
        myUserId: options.myUserId,
        canManageAi: options.canManageAi,
      }),
    );
    return isSeatSelectable(seatBy(mergedSeats.value, seatIndex));
  }

  it("房主可点空位，但在座与已预约的座位不可点", () => {
    expect(selectable({ myUserId: "host", canManageAi: true }, 4)).toBe(true);
    expect(selectable({ myUserId: "host", canManageAi: true }, 0)).toBe(false);
    // 别人已预约的座位：不可重复抢位。
    expect(selectable({ myUserId: "host", canManageAi: true }, 5)).toBe(false);
  });

  it("等待中在座玩家可移座；已有预约后不可再点", () => {
    expect(selectable({ myUserId: "host" }, 4)).toBe(true);
    const reservedByMe = {
      ...reservedRoom,
      pendingSeatReservations: [
        { userId: "host", username: "host", seatIndex: 6, status: "pending" },
      ] as RoomDetail["pendingSeatReservations"],
    };
    expect(selectable({ room: reservedByMe, myUserId: "host" }, 4)).toBe(false);
  });

  it("进行中：观战者可点空位（预约下一手），在座玩家也可点空位（添加 AI），无管理权限则不可点", () => {
    const playingRoom = roomWith(
      9,
      { 0: { userId: "host" } },
      {
        status: "playing",
        spectators: [{ userId: "watcher", username: "观战" }],
      },
    );
    expect(selectable({ room: playingRoom, myUserId: "watcher" }, 4)).toBe(
      true,
    );
    // 在座玩家（canManageAi）对局中也能点空位加 AI。
    expect(
      selectable({ room: playingRoom, myUserId: "host", canManageAi: true }, 4),
    ).toBe(true);
    expect(selectable({ room: playingRoom, myUserId: "host" }, 4)).toBe(false);
  });
});

describe("A2 手牌授权与牌背", () => {
  function snapshot(options: {
    myUserId: string;
    phase?: string;
    folded?: boolean;
    waitingOccupant?: boolean;
  }) {
    const occupants: Record<number, Occupant> = {
      0: { userId: "u_me" },
      2: { userId: "u_other" },
      3: { userId: "u_folded" },
    };
    if (options.waitingOccupant) occupants[5] = { userId: "u_wait" };
    const room = roomWith(9, occupants);
    room.pendingSeatReservations = [
      { userId: "u_res", username: "预约人", seatIndex: 4, status: "pending" },
    ];
    const others: PokerPlayer[] = [
      makePlayer({ userId: "u_other", seatIndex: 2, cards: [] }),
      makePlayer({
        userId: "u_folded",
        seatIndex: 3,
        folded: true,
        cards: [],
      }),
    ];
    const me = makePlayer({
      userId: "u_me",
      seatIndex: 0,
      bet: 40,
      cards: [
        { rank: "A", suit: "spades" },
        { rank: "K", suit: "hearts" },
      ],
    });
    // 已过滤快照：他人牌值不下发 → cards 为空数组。
    const players =
      options.myUserId === "u_me" ? [me, ...others] : others.slice();
    const pokerState = makeState(players, {
      phase: options.phase ?? "flop",
      pot: 260,
    });
    return { room, pokerState };
  }

  it("本人授权牌面正常，他人未授权只补两张牌背", () => {
    const mine = snapshot({ myUserId: "u_me" });
    const meView = useTablePresentation(source({ ...mine, myUserId: "u_me" }));
    const mySeat = seatBy(meView.mergedSeats.value, 0);
    // 在手未弃牌 → 请求牌背；但牌值已授权 → 不渲染牌背。
    expect(mySeat.showBacks).toBe(true);
    expect(seatShowsCardBacks(mySeat)).toBe(false);
    const myHtml = renderSeat(mySeat).html();
    expect(rankEntries(myHtml)).toEqual(["A", "K"]);
    expect(backCount(myHtml)).toBe(0);

    const otherSeat = seatBy(meView.mergedSeats.value, 2);
    expect(otherSeat.cards).toEqual([]);
    expect(seatShowsCardBacks(otherSeat)).toBe(true);
    const otherHtml = renderSeat(otherSeat).html();
    expect(rankEntries(otherHtml)).toEqual([]);
    expect(backCount(otherHtml)).toBe(2);
  });

  it("弃牌、预约、候场、结算后都不补牌背；观战快照无牌值", () => {
    const room = snapshot({ myUserId: "u_me", waitingOccupant: true });
    const view = useTablePresentation(source({ ...room, myUserId: "u_me" }));
    expect(seatShowsCardBacks(seatBy(view.mergedSeats.value, 3))).toBe(false);
    // 预约中的空座与候场（房间名单里有、本手名单里没有）都不补牌背。
    expect(seatShowsCardBacks(seatBy(view.mergedSeats.value, 4))).toBe(false);
    expect(seatShowsCardBacks(seatBy(view.mergedSeats.value, 5))).toBe(false);

    const settled = snapshot({ myUserId: "u_me", phase: "settled" });
    const settledView = useTablePresentation(
      source({ ...settled, myUserId: "u_me" }),
    );
    const settledOther = seatBy(settledView.mergedSeats.value, 2);
    expect(settledOther.showBacks).toBe(false);
    expect(seatShowsCardBacks(settledOther)).toBe(false);

    // 观战者只拿到已过滤快照：没有任何牌值，只有本手在牌且未弃牌的空数组补背。
    const spectated = snapshot({ myUserId: "watcher" });
    const spectatorView = useTablePresentation(
      source({ ...spectated, myUserId: "watcher" }),
    );
    const seatHtml = spectatorView.mergedSeats.value.map((seat) => ({
      index: seat.index,
      html: renderSeat(seat).html(),
    }));
    expect(rankEntries(seatHtml.map((s) => s.html).join(""))).toEqual([]);
    // 2 号座：在手未弃牌且牌值为空 → 两张牌背。
    expect(backCount(seatHtml[2].html)).toBe(2);
    // 3 号座已弃牌、本人座位不在过滤快照里 → 都不补背。
    expect(backCount(seatHtml[3].html)).toBe(0);
    expect(backCount(seatHtml[0].html)).toBe(0);
  });

  it("牌背判定：授权牌面优先，空数组才补背", () => {
    expect(
      seatShowsCardBacks({
        showBacks: true,
        cards: [
          { rank: "A", suit: "spades" },
          { rank: "K", suit: "hearts" },
        ],
      }),
    ).toBe(false);
    expect(seatShowsCardBacks({ showBacks: true, cards: [] })).toBe(true);
    expect(seatShowsCardBacks({ showBacks: false, cards: [] })).toBe(false);
  });
});

it("头像图集为每个基础造型分配独立位置，未设置时显示初始形象", () => {
  const positions = new Set<string>();
  for (const gender of portraits.gender)
    for (const hair of portraits.hair)
      for (const face of portraits.face) {
        const { backgroundPosition } = portraitPosition({
          gender,
          hair,
          face,
          shirt: "stone",
        });
        positions.add(backgroundPosition);
      }
  expect(positions.size).toBe(18);
  expect(portraitPosition().backgroundPosition).toBe("0% 0%");
});

describe("A1 0 号座在底部（椭圆与 ≤768px 圆角矩形）", () => {
  interface MqListener {
    (event: MediaQueryListEvent): void;
  }

  function stubMobileQuery(matches: boolean) {
    const listeners = new Set<MqListener>();
    const mq = {
      matches,
      media: "(max-width: 768px)",
      onchange: null,
      addEventListener: (_type: string, listener: MqListener) =>
        listeners.add(listener),
      removeEventListener: (_type: string, listener: MqListener) =>
        listeners.delete(listener),
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    };
    vi.stubGlobal("matchMedia", () => mq);
    return listeners;
  }

  function stubResizeObserver() {
    const callbacks: ((entry: ResizeObserverEntry) => void)[] = [];
    class ResizeObserverStub {
      cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
        callbacks.push((entry) => this.cb([entry], this as never));
      }
      observe() {}
      unobserve() {}
      disconnect() {
        callbacks.splice(0, callbacks.length);
      }
    }
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    return {
      fire(width: number, height: number) {
        callbacks.forEach((cb) =>
          cb({ contentRect: { width, height } } as ResizeObserverEntry),
        );
      },
    };
  }

  function seatPoint(style: string): { left: number; top: number } {
    const left = /left:\s*([\d.]+)%/.exec(style);
    const top = /top:\s*([\d.]+)%/.exec(style);
    return { left: Number(left?.[1] ?? NaN), top: Number(top?.[1] ?? NaN) };
  }

  function seatStyleAt(
    wrapper: ReturnType<typeof mount>,
    index: number,
  ): string {
    return wrapper.findAll(".seat-position")[index].attributes("style") ?? "";
  }

  it.each([false, true])(
    "换座只旋转显示坐标，空位点击保留原座号（移动端 %s）",
    async (mobile) => {
      stubMobileQuery(mobile);
      const observed = stubResizeObserver();
      const room = roomWith(9, { 5: { userId: "me" } }, { status: "waiting" });
      const wrapper = mount(PokerTable, {
        props: { room, pokerState: null, myUserId: "me", handResult: null },
      });
      observed.fire(mobile ? 300 : 960, mobile ? 320 : 580);
      await nextTick();
      const pos = seatPoint(seatStyleAt(wrapper, 5));
      expect(pos.left).toBeCloseTo(50);
      expect(pos.top).toBeGreaterThan(80);
      await wrapper.findAll(".empty-seat")[0].trigger("click");
      expect(wrapper.emitted("sit")).toEqual([[0]]);
      wrapper.unmount();
    },
  );

  for (const total of [4, 9]) {
    it(`${total} 人桌：桌面椭圆 0 号座在底部中点`, () => {
      stubMobileQuery(false);
      stubResizeObserver();
      const room = roomWith(total, { 0: { userId: "host" } });
      const wrapper = mount(PokerTable, {
        props: { room, pokerState: null, myUserId: "host", handResult: null },
      });
      const point = seatPoint(seatStyleAt(wrapper, 0));
      expect(point.left).toBeCloseTo(50, 5);
      expect(point.top).toBeGreaterThan(80);
      wrapper.unmount();
    });

    it(`${total} 人桌：≤768px 圆角矩形 0 号座在底部中点`, async () => {
      stubMobileQuery(true);
      const observed = stubResizeObserver();
      const room = roomWith(total, { 0: { userId: "host" } });
      const wrapper = mount(PokerTable, {
        props: { room, pokerState: null, myUserId: "host", handResult: null },
      });
      observed.fire(400, 600);
      await nextTick();
      const point = seatPoint(seatStyleAt(wrapper, 0));
      expect(point.left).toBeCloseTo(50, 5);
      expect(point.top).toBeGreaterThan(80);
      // 1 号座不能落在底部中点，避免与 0 号座重叠。
      const firstNeighbour = seatPoint(seatStyleAt(wrapper, 1));
      expect(firstNeighbour.left).not.toBeCloseTo(50, 1);
      wrapper.unmount();
    });
  }
});
