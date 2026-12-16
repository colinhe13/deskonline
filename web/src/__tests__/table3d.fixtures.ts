// 3D 测试共用夹具（非测试文件，文件名不匹配 *.test.ts）。
import { mount } from "@vue/test-utils";
import { nextTick, type Component } from "vue";
import { createPinia, setActivePinia } from "pinia";
import type { Router } from "vue-router";
import { useAuthStore } from "../stores/auth";
import { useWebSocket } from "../composables/useWebSocket";
import type { RoomDetail, SeatInfo } from "../stores/game";

export class MockWebSocket {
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

export function setupBrowserMocks(): void {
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

export function makeRoom(): RoomDetail {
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
      makeSeat(2, "阿哲", 2380),
      makeSeat(3, "Leon", 1620),
    ],
    spectators: [],
    pendingSeatReservations: [],
  };
}

export const pokerUpdate = {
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
        chips: 2380,
        bet: 100,
        totalBet: 200,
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

export async function openTableView(TableView: Component, router: Router) {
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
    data: JSON.stringify({
      type: "room:state",
      payload: { room: makeRoom() },
    }),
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
