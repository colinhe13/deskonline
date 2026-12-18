// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { mount } from "@vue/test-utils";
import TableSurface from "../components/table/TableSurface.vue";
vi.hoisted(() => vi.stubEnv("VITE_TABLE_3D", "0"));
import { TABLE_3D_ENABLED } from "../utils/featureFlags";
import type {
  HandResultInfo,
  PokerState,
  RoomDetail,
  SeatInfo,
} from "../stores/game";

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
  occupants: Record<number, Partial<SeatInfo> & { userId: string }>,
  overrides: Partial<RoomDetail> = {},
): RoomDetail {
  const seats = Array.from({ length: 9 }, (_, index) => makeSeat(index));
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
    maxPlayers: 9,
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

function pokerState(
  bet: number,
  overrides: Partial<PokerState> = {},
): PokerState {
  return {
    phase: "flop",
    communityCards: [],
    pot: 400,
    players: [
      {
        userId: "u3",
        username: "对手",
        seatIndex: 3,
        chips: 800,
        bet,
        totalBet: bet,
        folded: false,
        allIn: false,
        cards: [],
        isDealer: false,
        isSmallBlind: false,
        isBigBlind: false,
      },
    ],
    currentPlayerIndex: 0,
    dealerIndex: 0,
    smallBlind: 1,
    bigBlind: 2,
    currentBet: bet,
    minRaise: 2,
    handNumber: 3,
    ...overrides,
  };
}

const handResult: HandResultInfo = {
  winners: [{ userId: "u3", amount: 400 }],
  showdownCards: {},
  handNames: {},
  reason: "fold",
};

function mountSurface(overrides: { bet?: number; room?: RoomDetail } = {}) {
  const room =
    overrides.room ?? roomWith({ 0: { userId: "host" }, 3: { userId: "u3" } });
  return mount(TableSurface, {
    props: {
      room,
      pokerState: pokerState(overrides.bet ?? 0),
      myUserId: "host",
      handResult: null,
      canManageAi: true,
    },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("A 阶段新入口：只有经典桌", () => {
  it("显式关闭 3D：无画布、无切换入口", () => {
    expect(TABLE_3D_ENABLED).toBe(false);
    const wrapper = mountSurface();
    expect(wrapper.find("[data-surface-mode='classic']").exists()).toBe(true);
    expect(wrapper.findAll(".table-felt")).toHaveLength(1);
    expect(wrapper.find("canvas").exists()).toBe(false);
    const text = wrapper.text();
    expect(text).not.toContain("3D");
    expect(text).not.toContain("第一人称");
    expect(text).not.toContain("切换视角");
    wrapper.unmount();
  });

  it("容器只向上透传 sit 与 show-profile，不自己发房间操作", () => {
    let socketConstructions = 0;
    class ForbiddenSocket {
      constructor() {
        socketConstructions += 1;
      }
    }
    vi.stubGlobal("WebSocket", ForbiddenSocket);

    const wrapper = mountSurface();
    const seats = wrapper.findAll(".seat-position");
    expect(seats).toHaveLength(9);

    // 空位：只在可点时上抛 sit，一次点击一条。
    void seats[4].trigger("click");
    expect(wrapper.emitted("sit")).toEqual([[4]]);

    // 已占座位不可点，只上抛画像查看。
    void seats[3].trigger("click");
    expect(wrapper.emitted("sit")).toEqual([[4]]);
    void seats[3].find(".avatar").trigger("click");
    expect(wrapper.emitted("show-profile")).toEqual([["u3"]]);

    // 桌面容器从不建立 WebSocket 连接。
    expect(socketConstructions).toBe(0);
    wrapper.unmount();
  });

  it("空位可点性与展示一致：已预约/已占座不可点", () => {
    const room = roomWith(
      { 0: { userId: "host" }, 3: { userId: "u3" } },
      {
        status: "waiting",
        pendingSeatReservations: [
          {
            userId: "other",
            username: "other",
            seatIndex: 5,
            status: "pending",
          },
        ],
      },
    );
    const wrapper = mountSurface({ room });
    const selectable = wrapper
      .findAll(".seat-position")
      .map((seat) => seat.classes().includes("selectable"));
    expect(selectable[4]).toBe(true);
    expect(selectable[0]).toBe(false);
    expect(selectable[3]).toBe(false);
    expect(selectable[5]).toBe(false);

    void wrapper.findAll(".seat-position")[5].trigger("click");
    expect(wrapper.emitted("sit")).toBeUndefined();
    wrapper.unmount();
  });
});

describe("A4 飞筹与订阅边界", () => {
  it("带非零下注首次挂载不飞筹，只有下注增加才飞一次", async () => {
    const wrapper = mountSurface({ bet: 40 });
    await nextTick();
    expect(wrapper.findAll(".flight-chip")).toHaveLength(0);

    await wrapper.setProps({ pokerState: pokerState(120) });
    await nextTick();
    expect(wrapper.findAll(".flight-chip")).toHaveLength(1);

    // 重复快照（下注不变）不产生新的飞行。
    await wrapper.setProps({ pokerState: pokerState(120) });
    await nextTick();
    expect(wrapper.findAll(".flight-chip")).toHaveLength(1);
    wrapper.unmount();
  });

  it("重复包、赢家结果刷新与卸挂都不会新增订阅或重复渲染", async () => {
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const addEventListener = vi.fn(
      (_type: string, listener: (event: MediaQueryListEvent) => void) => {
        listeners.add(listener);
      },
    );
    const removeEventListener = vi.fn(
      (_type: string, listener: (event: MediaQueryListEvent) => void) => {
        listeners.delete(listener);
      },
    );
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      media: "(max-width: 768px)",
      onchange: null,
      addEventListener,
      removeEventListener,
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }));
    let observeCount = 0;
    let disconnectCount = 0;
    class ResizeObserverStub {
      observe() {
        observeCount += 1;
      }
      unobserve() {}
      disconnect() {
        disconnectCount += 1;
      }
    }
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);

    for (let round = 0; round < 3; round++) {
      const wrapper = mountSurface({ bet: 40 });
      await nextTick();
      // 同一份快照重复到达：座位数不变、不飞筹。
      for (let i = 0; i < 3; i++) {
        await wrapper.setProps({
          room: wrapper.props("room"),
          pokerState: pokerState(40),
          handResult,
        });
        await nextTick();
      }
      expect(wrapper.findAll(".seat-position")).toHaveLength(9);
      expect(wrapper.findAll(".flight-chip")).toHaveLength(0);
      wrapper.unmount();
    }

    // 每轮挂载只注册一次监听，卸载时全部清掉，不累积。
    expect(addEventListener).toHaveBeenCalledTimes(3);
    expect(removeEventListener).toHaveBeenCalledTimes(3);
    expect(observeCount).toBe(3);
    expect(disconnectCount).toBe(3);
    expect(listeners.size).toBe(0);
  });
});
