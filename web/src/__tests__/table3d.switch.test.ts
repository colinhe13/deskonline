// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { createPinia, setActivePinia } from "pinia";
import router from "../router";
import { useAuthStore } from "../stores/auth";
import { useWebSocket } from "../composables/useWebSocket";
import type {
  SeatAnchor,
  Table3DSceneHandle,
  Table3DSceneOptions,
} from "../table3d/types";
import type { RoomDetail, SeatInfo } from "../stores/game";

const setGaze = vi.fn();
const h = vi.hoisted(() => {
  const scene = {
    created: 0,
    disposed: 0,
    renders: 0,
    contextLost: null as null | (() => void),
    anchors: [] as SeatAnchor[],
  };
  const loader: {
    impl: () => Promise<{
      createTable3DScene: (o: Table3DSceneOptions) => Table3DSceneHandle;
    }>;
  } = {
    impl: async () => ({
      createTable3DScene: () => {
        throw new Error("unset");
      },
    }),
  };
  return { scene, loader };
});

vi.mock("../table3d/loader", () => ({
  loadTable3DScene: () => h.loader.impl(),
}));

vi.stubEnv("VITE_TABLE_3D", "1");

const { default: TableView } = await import("../views/TableView.vue");
const { TABLE_3D_ENABLED } = await import("../utils/featureFlags");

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

function makeSeat(index: number, userId: string | null, chips = 0): SeatInfo {
  return {
    index,
    userId,
    username: userId,
    chips,
    buyIn: chips,
    connected: true,
    autoManaged: false,
    confirmed: true,
  };
}

function makeRoom(): RoomDetail {
  return {
    id: "r1",
    hostId: "host",
    playerCount: 4,
    confirmedCount: 4,
    maxPlayers: 4,
    smallBlind: 1,
    bigBlind: 2,
    minBuyIn: 150,
    maxBuyIn: 750,
    status: "playing",
    seats: [
      makeSeat(0, "host", 2000),
      makeSeat(1, "小夏", 1960),
      makeSeat(2, "阿哲", 2480),
      makeSeat(3, "Leon", 1620),
    ],
    spectators: [],
    pendingSeatReservations: [],
  };
}

const pokerUpdate = {
  state: {
    phase: "flop",
    communityCards: [
      { rank: "K", suit: "spades" },
      { rank: "7", suit: "hearts" },
      { rank: "2", suit: "clubs" },
    ],
    pot: 400,
    players: [
      {
        userId: "host",
        username: "host",
        seatIndex: 0,
        chips: 2000,
        bet: 0,
        totalBet: 100,
        folded: false,
        allIn: false,
        cards: [
          { rank: "A", suit: "spades" },
          { rank: "K", suit: "hearts" },
        ],
        isDealer: true,
        isSmallBlind: false,
        isBigBlind: false,
      },
      {
        userId: "小夏",
        username: "小夏",
        seatIndex: 1,
        chips: 1960,
        bet: 0,
        totalBet: 100,
        folded: false,
        allIn: false,
        cards: [],
        isDealer: false,
        isSmallBlind: true,
        isBigBlind: false,
      },
      {
        userId: "阿哲",
        username: "阿哲",
        seatIndex: 2,
        chips: 2480,
        bet: 0,
        totalBet: 100,
        folded: false,
        allIn: false,
        cards: [],
        isDealer: false,
        isSmallBlind: false,
        isBigBlind: true,
      },
      {
        userId: "Leon",
        username: "Leon",
        seatIndex: 3,
        chips: 1620,
        bet: 0,
        totalBet: 100,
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
    currentBet: 0,
    minRaise: 2,
    handNumber: 21,
  },
  availableActions: [
    { type: "fold" },
    { type: "check" },
    { type: "raise", min: 2, max: 700 },
    { type: "allin", amount: 700 },
  ],
};

function fakeScene() {
  h.loader.impl = async () => ({
    createTable3DScene: (options: Table3DSceneOptions) => {
      h.scene.created += 1;
      h.scene.contextLost = options.onContextLost;
      return {
        update: () => {},
        setGaze,
        setCamera: () => {},
        hitAnchors: () => h.scene.anchors,
        resize: () => {},
        render: () => {
          h.scene.renders += 1;
        },
        dispose: () => {
          h.scene.disposed += 1;
        },
      };
    },
  });
}

interface Session {
  wrapper: ReturnType<typeof mount>;
  sock: MockWebSocket;
  marks: () => { type: string }[];
}

async function openTable(): Promise<Session> {
  const pinia = createPinia();
  setActivePinia(pinia);
  const auth = useAuthStore();
  auth.user = { id: "host", username: "host", points: 0 };
  const ws = useWebSocket();
  ws.connect();
  const sock = MockWebSocket.instances[MockWebSocket.instances.length - 1];
  sock.open();
  await router.push("/table/r1");
  const wrapper = mount(TableView, { global: { plugins: [pinia, router] } });
  sock.onmessage?.({
    data: JSON.stringify({ type: "room:state", payload: { room: makeRoom() } }),
  });
  sock.onmessage?.({
    data: JSON.stringify({ type: "poker:update", payload: pokerUpdate }),
  });
  await nextTick();
  return {
    wrapper,
    sock,
    marks: () => sock.sent.map((raw) => JSON.parse(raw) as { type: string }),
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 1500) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) return false;
    await new Promise((resolve) => setTimeout(resolve, 5));
    await nextTick();
  }
  return true;
}

async function enter3d(wrapper: ReturnType<typeof mount>) {
  const entry = wrapper.find(".surface-switch-btn");
  expect(entry.exists()).toBe(true);
  await entry.trigger("click");
  await nextTick();
  // 宿主组件与场景都是异步分包：等 3D 就绪（或已回退）再断言。
  await waitFor(
    () => h.scene.created > 0 || wrapper.find(".surface-notice").exists(),
  );
  await nextTick();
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
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    {} as never,
  );
  h.scene.created = 0;
  h.scene.disposed = 0;
  h.scene.contextLost = null;
  h.scene.anchors = [{ seatIndex: 0, x: 50, y: 50, radius: 40 }];
  fakeScene();
});

afterEach(() => {
  useWebSocket().disconnect();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("B 默认仍是经典桌，只有显式切换才进 3D", () => {
  it("开关打开也先渲染经典桌：无 canvas、无 WebGL、无消息", async () => {
    expect(TABLE_3D_ENABLED).toBe(true);
    const { wrapper, marks } = await openTable();
    expect(wrapper.find("[data-surface-mode='classic']").exists()).toBe(true);
    expect(wrapper.findAll("canvas")).toHaveLength(0);
    expect(h.scene.created).toBe(0);
    expect(wrapper.find(".surface-switch-btn").text()).toContain("3D 视角");
    // 经典桌本身可用
    expect(wrapper.findAll(".seat-position")).toHaveLength(4);
    expect(marks().every((m) => m.type === "reconnect")).toBe(true);
    wrapper.unmount();
  });

  it("切到 3D 再切回经典：无额外消息、操作栏未重挂、已输入金额不丢", async () => {
    const { wrapper, sock, marks } = await openTable();
    const actionBar = wrapper.find(".action-bar");
    expect(actionBar.exists()).toBe(true);
    const actionBarNode = actionBar.element;
    const amountInput = wrapper.find(".raise-control input[type='number']");
    await amountInput.setValue("137");
    expect((amountInput.element as HTMLInputElement).value).toBe("137");

    const before = marks().length;
    await enter3d(wrapper);

    // 3D 已创建并出图；经典层隐藏但不卸载。
    expect(h.scene.created).toBe(1);
    expect(wrapper.find("[data-surface-mode='three']").exists()).toBe(true);
    expect(wrapper.find(".table-classic").classes()).toContain("is-hidden");
    expect(wrapper.findAll(".seat-position")).toHaveLength(4);

    // 同一连接、同一手：切换不产生任何房间/牌局/建议/带入消息。
    expect(marks().length).toBe(before);

    // 回经典
    await wrapper.find(".hud-classic").trigger("click");
    await nextTick();
    expect(wrapper.find("[data-surface-mode='classic']").exists()).toBe(true);
    expect(wrapper.findAll("canvas")).toHaveLength(0);
    expect(h.scene.disposed).toBe(1);

    // 操作栏是同一个 DOM 实例，金额保持。
    expect(wrapper.find(".action-bar").element).toBe(actionBarNode);
    expect(
      (
        wrapper.find(".raise-control input[type='number']")
          .element as HTMLInputElement
      ).value,
    ).toBe("137");
    // 全程只有握手 reconnect，没有 reconnect / room:join / 带入 / 建议 / 下注。
    const types = marks().map((m) => m.type);
    expect(types.filter((t) => t !== "reconnect")).toEqual([]);
    expect(sock.sent.length).toBe(before);
    wrapper.unmount();
  });

  it("看牌不发 poker:reveal：按住看牌期间消息数不变", async () => {
    const { wrapper, sock, marks } = await openTable();
    await enter3d(wrapper);
    const before = marks().length;
    const peek = wrapper.find(".hud-peek");
    await peek.trigger("pointerdown");
    await nextTick();
    await peek.trigger("pointerup");
    await nextTick();
    expect(marks().length).toBe(before);
    expect(marks().some((m) => m.type === "poker:reveal")).toBe(false);
    expect(sock.sent.length).toBe(before);
    wrapper.unmount();
  });

  it("同桌视线只更新对应座位，错房、错座、越界和退回经典桌后均忽略", async () => {
    const { wrapper, sock } = await openTable();
    await enter3d(wrapper);
    setGaze.mockClear();
    const sendGaze = (patch: object = {}) =>
      sock.onmessage?.({
        data: JSON.stringify({
          type: "room:gaze",
          payload: {
            roomId: "r1",
            seatIndex: 1,
            userId: "小夏",
            focus: 3,
            ...patch,
          },
        }),
      });
    sendGaze({ roomId: "r2" });
    sendGaze({ seatIndex: 2 });
    sendGaze({ focus: 4 });
    expect(setGaze).not.toHaveBeenCalled();
    sendGaze();
    expect(setGaze).toHaveBeenCalledWith(1, expect.any(Number));
    sendGaze({ focus: null });
    expect(setGaze).toHaveBeenLastCalledWith(1, null);
    await wrapper.find(".hud-classic").trigger("click");
    sendGaze();
    expect(setGaze).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });

  it("上下文丢失 → 回经典桌 + 中文提示 + 本局不再给入口，牌局仍可操作", async () => {
    const { wrapper, marks } = await openTable();
    await enter3d(wrapper);
    expect(h.scene.created).toBe(1);

    h.scene.contextLost?.();
    await nextTick();
    expect(wrapper.find("[data-surface-mode='classic']").exists()).toBe(true);
    expect(wrapper.find(".surface-notice").text()).toContain(
      "已切换到经典牌桌，可继续游戏",
    );
    expect(wrapper.findAll("canvas")).toHaveLength(0);
    expect(h.scene.disposed).toBe(1);

    // 入口变为不可用，避免循环重试。
    const entry = wrapper.find(".surface-switch-btn");
    expect(entry.attributes("disabled")).toBeDefined();
    await entry.trigger("click");
    await nextTick();
    expect(h.scene.created).toBe(1);
    // 回退没有产生额外消息，牌局仍可操作。
    expect(marks().every((m) => m.type === "reconnect")).toBe(true);
    expect(wrapper.find(".action-bar").exists()).toBe(true);
    wrapper.unmount();
  });

  it("导入失败 → 同样回经典桌并提示，且不创建渲染器", async () => {
    h.loader.impl = async () => {
      throw new Error("chunk failed");
    };
    const { wrapper } = await openTable();
    await enter3d(wrapper);
    expect(wrapper.find("[data-surface-mode='classic']").exists()).toBe(true);
    expect(wrapper.find(".surface-notice").text()).toContain(
      "已切换到经典牌桌，可继续游戏",
    );
    expect(h.scene.created).toBe(0);
    expect(wrapper.findAll("canvas")).toHaveLength(0);
    wrapper.unmount();
  });
});
