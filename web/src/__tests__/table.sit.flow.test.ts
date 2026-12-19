// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import TableView from "../views/TableView.vue";
import router from "../router";
import PotDisplay from "../components/table/PotDisplay.vue";
import { useWebSocket } from "../composables/useWebSocket";
import { useAuthStore } from "../stores/auth";
import { useGameStore } from "../stores/game";
import { resetSfxForTests } from "../utils/sfx";
import type {
  AiAccountOption,
  PokerPlayer,
  PokerState,
  RoomDetail,
  SeatInfo,
} from "../stores/game";

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: MockWebSocket[] = [];

  readyState = MockWebSocket.CONNECTING;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  url: string;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close(code?: number) {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.({ code: code ?? 1000 });
  }

  open() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }
}

interface SentMessage {
  type: string;
  payload?: Record<string, unknown>;
}

const aiOptions: AiAccountOption[] = [
  {
    username: "AI_XiaoZhi",
    difficultyStars: 3,
    available: true,
  },
  {
    username: "AI_Abb",
    difficultyStars: 2,
    available: false,
  },
];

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

function makePlayer(
  overrides: Partial<PokerPlayer> & { userId: string },
): PokerPlayer {
  return {
    username: overrides.userId,
    seatIndex: 0,
    chips: 1000,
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

interface TableSession {
  wrapper: ReturnType<typeof mount>;
  sock: MockWebSocket;
  pinia: ReturnType<typeof createPinia>;
  mark: () => number;
}

async function openTable(options: {
  room: RoomDetail;
  myUserId: string;
}): Promise<TableSession> {
  const pinia = createPinia();
  setActivePinia(pinia);
  const auth = useAuthStore();
  auth.user = { id: options.myUserId, username: options.myUserId, points: 0 };

  const ws = useWebSocket();
  ws.connect();
  const sock = MockWebSocket.instances[MockWebSocket.instances.length - 1];
  sock.open();
  await router.push("/table/r1");
  const wrapper = mount(TableView, { global: { plugins: [pinia, router] } });
  push(sock, "room:state", { room: options.room, aiOptions });
  await nextTick();
  return { wrapper, sock, pinia, mark: () => sock.sent.length };
}

function push(sock: MockWebSocket, type: string, payload: unknown) {
  sock.onmessage?.({ data: JSON.stringify({ type, payload }) });
}

function sentAfter(sock: MockWebSocket, mark: number): SentMessage[] {
  return sock.sent.slice(mark).map((raw) => JSON.parse(raw) as SentMessage);
}

async function clickText(wrapper: ReturnType<typeof mount>, text: string) {
  const button = wrapper
    .findAll("button")
    .find((candidate) => candidate.text().includes(text));
  if (!button) throw new Error(`找不到按钮：${text}`);
  await button.trigger("click");
  await nextTick();
}

function seatAt(wrapper: ReturnType<typeof mount>, index: number) {
  return wrapper.findAll(".seat-position")[index];
}

const storage = new Map<string, string>();
const sessionStore = new Map<string, string>();

function makeStorage(map: Map<string, string>): Storage {
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    clear: () => map.clear(),
    key: (index: number) => [...map.keys()][index] ?? null,
    get length() {
      return map.size;
    },
  } as unknown as Storage;
}

beforeEach(() => {
  MockWebSocket.instances = [];
  storage.clear();
  sessionStore.clear();
  storage.set("token", "test-token");
  Object.defineProperty(globalThis, "localStorage", {
    value: makeStorage(storage),
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "sessionStorage", {
    value: makeStorage(sessionStore),
    configurable: true,
    writable: true,
  });
  globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;
});

afterEach(() => {
  useWebSocket().disconnect();
  vi.restoreAllMocks();
});

describe("A3 房间页真实容器：空位菜单与移座", () => {
  it("等待中房主点空位只出现菜单，确认移座只发一条 room:move-seat", async () => {
    const room = roomWith(
      { 0: { userId: "host", username: "房主", chips: 750 } },
      { status: "waiting" },
    );
    const { wrapper, sock, mark } = await openTable({ room, myUserId: "host" });

    await seatAt(wrapper, 3).trigger("click");
    await nextTick();
    expect(wrapper.text()).toContain("4 号座位");
    expect(wrapper.text()).toContain("坐到这里");
    expect(wrapper.text()).toContain("添加 AI");
    const before = mark();
    expect(sentAfter(sock, before)).toEqual([]);

    await clickText(wrapper, "坐到这里");
    expect(sentAfter(sock, before)).toEqual([
      { type: "room:move-seat", payload: { seatIndex: 3 } },
    ]);
    expect(wrapper.find(".modal-overlay").exists()).toBe(false);
    wrapper.unmount();
  });

  it("指定 0 号座 AI 仍带座号（0 不被当成“未指定”）；取消后顶栏添加 AI 不带座号", async () => {
    const room = roomWith(
      { 1: { userId: "host", username: "房主", chips: 750 } },
      { status: "waiting" },
    );
    const { wrapper, sock, mark } = await openTable({ room, myUserId: "host" });

    // 从 0 号空位菜单进 AI 选择：必须带 seatIndex: 0。
    await seatAt(wrapper, 0).trigger("click");
    await nextTick();
    const addAiMenuItem = wrapper
      .findAll(".modal-overlay button")
      .find((candidate) => candidate.text().includes("添加 AI"));
    expect(addAiMenuItem).toBeTruthy();
    await addAiMenuItem!.trigger("click");
    await nextTick();
    expect(wrapper.text()).toContain("选择要加入 1 号座位的 AI 玩家");
    const beforeSeatAi = mark();
    const target = wrapper.findAll(".ai-option")[0];
    await target.trigger("click");
    await nextTick();
    expect(sentAfter(sock, beforeSeatAi)).toEqual([
      {
        type: "ai:add",
        payload: { aiUsername: "AI_XiaoZhi", seatIndex: 0 },
      },
    ]);
    expect(wrapper.find(".modal-overlay").exists()).toBe(false);

    // 顶栏“添加 AI”：不带座号。
    const beforeHeader = mark();
    await wrapper.find(".add-ai-btn").trigger("click");
    await nextTick();
    expect(wrapper.text()).toContain("选择要加入本桌的 AI 玩家");
    await wrapper.findAll(".ai-option")[0].trigger("click");
    await nextTick();
    const messages = sentAfter(sock, beforeHeader);
    expect(messages).toHaveLength(1);
    expect(messages[0].type).toBe("ai:add");
    expect(messages[0].payload).toEqual({ aiUsername: "AI_XiaoZhi" });
    expect(Object.keys(messages[0].payload ?? {})).toEqual(["aiUsername"]);
    wrapper.unmount();
  });

  it("进行中房主点空位直接进 AI 选择，选择后只发一条带座号的 ai:add", async () => {
    const room = roomWith({
      0: { userId: "host", username: "房主", chips: 750 },
    });
    const { wrapper, sock, mark } = await openTable({ room, myUserId: "host" });

    await seatAt(wrapper, 5).trigger("click");
    await nextTick();
    expect(wrapper.text()).not.toContain("坐到这里");
    expect(wrapper.text()).toContain("选择要加入 6 号座位的 AI 玩家");
    const before = mark();
    await wrapper.findAll(".ai-option")[0].trigger("click");
    await nextTick();
    expect(sentAfter(sock, before)).toEqual([
      { type: "ai:add", payload: { aiUsername: "AI_XiaoZhi", seatIndex: 5 } },
    ]);
    wrapper.unmount();
  });
  it("非房主在座玩家也能打开添加 AI、点空位加 AI 和移除 AI", async () => {
    const room = roomWith(
      {
        0: { userId: "host", username: "房主", chips: 750 },
        1: { userId: "bob", username: "Bob", chips: 750 },
        3: { userId: "ai1", username: "小智", chips: 500, isAi: true },
      },
      { status: "waiting" },
    );
    const { wrapper, sock, mark } = await openTable({ room, myUserId: "bob" });

    expect(wrapper.find(".add-ai-btn").exists()).toBe(true);

    await seatAt(wrapper, 5).trigger("click");
    await nextTick();
    expect(wrapper.text()).toContain("6 号座位");
    const addAiMenuItem = wrapper
      .findAll(".modal-overlay button")
      .find((candidate) => candidate.text().includes("添加 AI"));
    expect(addAiMenuItem).toBeTruthy();
    await addAiMenuItem!.trigger("click");
    await nextTick();
    const beforeAdd = mark();
    await wrapper.findAll(".ai-option")[0].trigger("click");
    await nextTick();
    expect(sentAfter(sock, beforeAdd)).toEqual([
      { type: "ai:add", payload: { aiUsername: "AI_XiaoZhi", seatIndex: 5 } },
    ]);

    await seatAt(wrapper, 3).find(".avatar").trigger("click");
    await nextTick();
    expect(wrapper.text()).toContain("移除 AI");
    const beforeRemove = mark();
    await clickText(wrapper, "移除 AI");
    expect(sentAfter(sock, beforeRemove)).toEqual([
      { type: "ai:remove", payload: { targetUserId: "ai1" } },
    ]);
    wrapper.unmount();
  });
});

describe("A3 观战者：入座、预约与取消", () => {
  it("等待中观战者点空位只发一条 room:join（带 roomId 与座号）", async () => {
    const room = roomWith(
      { 0: { userId: "host", username: "房主", chips: 750 } },
      {
        status: "waiting",
        spectators: [{ userId: "watcher", username: "观战者" }],
      },
    );
    const { wrapper, sock, mark } = await openTable({
      room,
      myUserId: "watcher",
    });

    const before = mark();
    await seatAt(wrapper, 4).trigger("click");
    await nextTick();
    expect(sentAfter(sock, before)).toEqual([
      { type: "room:join", payload: { roomId: "r1", seatIndex: 4 } },
    ]);
    wrapper.unmount();
  });

  it("进行中观战者预约下一手只发一条 room:queue-join，已预约座位不可再抢，取消只发一条", async () => {
    const room = roomWith(
      { 0: { userId: "host", username: "房主", chips: 750 } },
      {
        status: "playing",
        spectators: [{ userId: "watcher", username: "观战者" }],
      },
    );
    const { wrapper, sock, mark } = await openTable({
      room,
      myUserId: "watcher",
    });

    await seatAt(wrapper, 4).trigger("click");
    await nextTick();
    expect(wrapper.text()).toContain("预约下一手带入");
    const beforeQueue = mark();
    await clickText(wrapper, "确认预约");
    expect(sentAfter(sock, beforeQueue)).toEqual([
      {
        type: "room:queue-join",
        payload: { roomId: "r1", seatIndex: 4, buyIn: 150 },
      },
    ]);

    push(sock, "room:queue-join:accepted", {});
    await nextTick();
    push(sock, "room:state", {
      room: {
        ...room,
        pendingSeatReservations: [
          {
            userId: "watcher",
            username: "观战者",
            seatIndex: 4,
            status: "pending",
          },
          {
            userId: "other",
            username: "他人",
            seatIndex: 6,
            status: "pending",
          },
        ],
      },
      aiOptions,
    });
    await nextTick();
    expect(wrapper.text()).toContain("已预约 5 号座位");

    // 自己已预约的座位、别人已预约的座位都不可再点，弹窗与消息都不出现。
    const beforeDuplicate = mark();
    await seatAt(wrapper, 4).trigger("click");
    await seatAt(wrapper, 6).trigger("click");
    await nextTick();
    expect(sentAfter(sock, beforeDuplicate)).toEqual([]);
    expect(wrapper.findAll(".confirm-buyin")).toHaveLength(0);

    await clickText(wrapper, "取消预约");
    expect(sentAfter(sock, beforeDuplicate)).toEqual([
      { type: "room:cancel-queue-join", payload: {} },
    ]);
    wrapper.unmount();
  });
});

describe("A3 画像移除与本手后离场", () => {
  it("房主移除 AI 只发一条 ai:remove 并关闭弹窗；pendingLeave 时只提示不可移除", async () => {
    const room = roomWith({
      0: { userId: "host", username: "房主", chips: 750 },
      3: { userId: "ai1", username: "小智", chips: 500, isAi: true },
    });
    const { wrapper, sock, mark } = await openTable({ room, myUserId: "host" });

    await seatAt(wrapper, 3).find(".avatar").trigger("click");
    await nextTick();
    expect(wrapper.text()).toContain("移除 AI");
    const beforeRemove = mark();
    await clickText(wrapper, "移除 AI");
    expect(sentAfter(sock, beforeRemove)).toEqual([
      { type: "ai:remove", payload: { targetUserId: "ai1" } },
    ]);
    expect(wrapper.find(".modal-overlay").exists()).toBe(false);

    // 待离场的 AI：座位上显示标记，画像里只提示、不再给移除按钮。
    push(sock, "room:state", {
      room: roomWith({
        0: { userId: "host", username: "房主", chips: 750 },
        3: {
          userId: "ai1",
          username: "小智",
          chips: 500,
          isAi: true,
          pendingLeave: true,
        },
      }),
      aiOptions,
    });
    await nextTick();
    expect(wrapper.text()).toContain("本手后离场");
    await seatAt(wrapper, 3).find(".avatar").trigger("click");
    await nextTick();
    expect(wrapper.text()).toContain("该 AI 将在本手结束后离场");
    expect(wrapper.find(".btn-remove").exists()).toBe(false);
    const before = mark();
    await clickText(wrapper, "关闭");
    expect(sentAfter(sock, before)).toEqual([]);
    wrapper.unmount();
  });
});

describe("A2 房间页横幅与底池（结果先到再 settled）", () => {
  it("结果先到、settled 后不清横幅，底池只显示服务端数值", async () => {
    const room = roomWith({
      0: { userId: "host", username: "房主", chips: 600 },
    });
    const { wrapper, sock } = await openTable({ room, myUserId: "host" });

    const state = (pot: number, bet: number): PokerState => ({
      phase: "flop",
      communityCards: [],
      pot,
      players: [makePlayer({ userId: "host", seatIndex: 0, bet })],
      currentPlayerIndex: 0,
      dealerIndex: 0,
      smallBlind: 1,
      bigBlind: 2,
      currentBet: bet,
      minRaise: 2,
      handNumber: 3,
    });

    push(sock, "poker:update", {
      state: state(400, 100),
      availableActions: [],
    });
    await nextTick();
    expect(wrapper.findComponent(PotDisplay).props("amount")).toBe(400);

    push(sock, "poker:hand_result", {
      winners: [{ userId: "host", amount: 400 }],
      showdownCards: {},
      handNames: { host: "一对 A" },
      reason: "showdown",
      displayMs: 60_000,
    });
    await nextTick();
    expect(wrapper.find(".hand-result-banner").exists()).toBe(true);
    expect(wrapper.text()).toContain("+400");

    push(sock, "poker:update", {
      state: { ...state(400, 200), phase: "settled" },
      availableActions: [],
    });
    await nextTick();
    // settled 之后再算一次下注也不能把底池重复累加。
    expect(wrapper.findComponent(PotDisplay).props("amount")).toBe(400);
    expect(wrapper.find(".hand-result-banner").exists()).toBe(true);

    push(sock, "poker:update", {
      state: { ...state(500, 0), phase: "preflop" },
      availableActions: [],
    });
    await nextTick();
    expect(wrapper.findComponent(PotDisplay).props("amount")).toBe(500);
    expect(wrapper.find(".hand-result-banner").exists()).toBe(false);
    wrapper.unmount();
  });
});

describe("A4 一次确认只发一条", () => {
  it("带入确认一次点击只发一条 room:confirm", async () => {
    const room = roomWith(
      {
        0: {
          userId: "host",
          username: "房主",
          chips: 750,
          confirmed: false,
        },
      },
      { status: "waiting", confirmedCount: 0 },
    );
    const { wrapper, sock, mark } = await openTable({ room, myUserId: "host" });

    const before = mark();
    await wrapper.find(".confirm-buyin .confirm-btn").trigger("click");
    await nextTick();
    expect(sentAfter(sock, before)).toEqual([
      { type: "room:confirm", payload: { buyIn: 150 } },
    ]);
    wrapper.unmount();
  });

  it("快捷档命中后一次确认只发一条 poker:action，牌桌布局容器不挤动", async () => {
    const room = roomWith({
      0: { userId: "host", username: "房主", chips: 750 },
    });
    const { wrapper, sock, mark } = await openTable({ room, myUserId: "host" });

    push(sock, "poker:update", {
      state: {
        phase: "preflop",
        communityCards: [],
        pot: 3,
        players: [
          makePlayer({ userId: "host", seatIndex: 0, chips: 750, bet: 0 }),
        ],
        currentPlayerIndex: 0,
        dealerIndex: 0,
        smallBlind: 1,
        bigBlind: 2,
        currentBet: 2,
        minRaise: 2,
        handNumber: 4,
      },
      availableActions: [
        { type: "fold" },
        { type: "check" },
        { type: "raise", min: 2, max: 750 },
        { type: "allin", amount: 750 },
      ],
    });
    await nextTick();
    expect(wrapper.findAll(".action-bar")).toHaveLength(1);
    // 固定底部预留：牌桌容器始终是唯一挂载点。
    expect(wrapper.findAll(".table-main .table-surface")).toHaveLength(1);
    expect(wrapper.findAll(".table-main canvas")).toHaveLength(0);

    const before = mark();
    expect(wrapper.find(".raise-control").exists()).toBe(false);
    await wrapper.get(".btn-size").trigger("click");
    await wrapper.get(".back-action").trigger("click");
    expect(sentAfter(sock, before)).toEqual([]);
    await wrapper.get(".btn-size").trigger("click");
    await clickText(wrapper, "3BB");
    await wrapper.find(".raise-control .btn-raise").trigger("click");
    await nextTick();
    expect(sentAfter(sock, before)).toEqual([
      { type: "poker:action", payload: { action: "raise", amount: 6 } },
    ]);
    wrapper.unmount();
  });
});

describe("A4 卸载与重挂不新增重复订阅", () => {
  it("卸载后不再接收房间快照，重挂后只处理一次", async () => {
    const roomA = roomWith(
      { 0: { userId: "host", username: "房主", chips: 750 } },
      { status: "waiting" },
    );
    const { wrapper, sock, pinia } = await openTable({
      room: roomA,
      myUserId: "host",
    });
    const game = useGameStore();
    expect(game.room?.id).toBe("r1");

    const setRoom = vi.spyOn(game, "setRoom");
    wrapper.unmount();
    push(sock, "room:state", { room: { ...roomA, id: "r2" }, aiOptions });
    await nextTick();
    expect(setRoom).not.toHaveBeenCalled();

    const remounted = mount(TableView, {
      global: { plugins: [pinia, router] },
    });
    await nextTick();
    push(sock, "room:state", { room: { ...roomA, id: "r2" }, aiOptions });
    await nextTick();
    expect(setRoom).toHaveBeenCalledTimes(1);
    expect(game.room?.id).toBe("r2");
    expect(remounted.findAll(".seat-position")).toHaveLength(9);
    remounted.unmount();
  });
});

describe("房间页聊天与更多菜单（UX 回归）", () => {
  it("聊天默认收起，收起时累积未读，展开后清零，可再次收起或按 Esc 关闭", async () => {
    resetSfxForTests();
    const room = roomWith(
      { 0: { userId: "host", username: "房主", chips: 750 } },
      { status: "waiting" },
    );
    const { wrapper, sock } = await openTable({ room, myUserId: "host" });

    expect(wrapper.find(".chat-container").classes()).not.toContain("open");
    expect(wrapper.find(".chat-toggle").exists()).toBe(true);

    push(sock, "room:chat:message", {
      message: {
        id: "m1",
        userId: "other",
        username: "Bob",
        text: "你好",
        sentAt: 1,
      },
    });
    await nextTick();
    expect(wrapper.find(".chat-badge").text()).toBe("1");

    await wrapper.find(".chat-toggle").trigger("click");
    await nextTick();
    expect(wrapper.find(".chat-container").classes()).toContain("open");
    expect(wrapper.find(".chat-badge").exists()).toBe(false);

    // 展开期间的新消息不累积未读
    push(sock, "room:chat:message", {
      message: {
        id: "m2",
        userId: "other",
        username: "Bob",
        text: "还在吗",
        sentAt: 2,
      },
    });
    await nextTick();

    await wrapper.find(".chat-close").trigger("click");
    await nextTick();
    expect(wrapper.find(".chat-container").classes()).not.toContain("open");
    expect(wrapper.find(".chat-badge").exists()).toBe(false);

    await wrapper.find(".chat-toggle").trigger("click");
    await nextTick();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await nextTick();
    expect(wrapper.find(".chat-container").classes()).not.toContain("open");
    wrapper.unmount();
  });

  it("更多菜单收起次要操作，音效开关可切换并持久化", async () => {
    resetSfxForTests();
    const room = roomWith(
      { 0: { userId: "host", username: "房主", chips: 750 } },
      { status: "waiting" },
    );
    const { wrapper } = await openTable({ room, myUserId: "host" });

    const soundBtn = wrapper.find(".sound-btn");
    expect(soundBtn.attributes("aria-pressed")).toBe("true");
    await soundBtn.trigger("click");
    expect(soundBtn.attributes("aria-pressed")).toBe("false");
    expect(storage.get("deskonline:sfx-enabled")).toBe("0");
    await soundBtn.trigger("click");
    expect(soundBtn.attributes("aria-pressed")).toBe("true");

    const moreBtn = wrapper.find(".more-btn");
    expect(moreBtn.attributes("aria-expanded")).toBe("false");
    expect(wrapper.find(".more-menu").exists()).toBe(false);

    await moreBtn.trigger("click");
    expect(moreBtn.attributes("aria-expanded")).toBe("true");
    const items = wrapper.findAll(".more-menu .more-item");
    const texts = items.map((item) => item.text());
    expect(texts).toContain("房间设置");
    expect(texts).toContain("移交房主");
    expect(texts).toContain("添加 AI");
    expect(texts.some((text) => /切换到.*色模式/.test(text))).toBe(true);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await nextTick();
    expect(wrapper.find(".more-menu").exists()).toBe(false);

    await moreBtn.trigger("click");
    const settingsItem = wrapper
      .findAll(".more-menu .more-item")
      .find((item) => item.text() === "房间设置");
    await settingsItem!.trigger("click");
    await nextTick();
    expect(wrapper.find(".modal-overlay").exists()).toBe(true);
    wrapper.unmount();
  });
});
