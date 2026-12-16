/// <reference types="node" />
// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createPinia, setActivePinia } from "pinia";
import router from "../router";
import { useAuthStore } from "../stores/auth";
import { useWebSocket } from "../composables/useWebSocket";
import type { RoomDetail, SeatInfo, SpectatorInfo } from "../stores/game";
import type { Table3DSceneHandle, Table3DSceneOptions } from "../table3d/types";
import { MockWebSocket, makeRoom, setupBrowserMocks } from "./table3d.fixtures";

const h = vi.hoisted(() => {
  const scene = { created: 0 };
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

function fakeScene() {
  h.loader.impl = async () => ({
    createTable3DScene: () => {
      h.scene.created += 1;
      return {
        update: () => {},
        setCamera: () => {},
        hitAnchors: () => [],
        resize: () => {},
        render: () => {},
        dispose: () => {},
        labelStats: () => ({
          occupiedSeats: 2,
          renderedPlates: 1,
          emptySeatPlates: 0,
          reservedSeats: 0,
          anchors: 9,
        }),
      };
    },
  });
}

function seat(
  index: number,
  userId: string | null,
  username: string | null,
  confirmed = false,
): SeatInfo {
  return {
    index,
    userId,
    username,
    chips: 0,
    buyIn: 0,
    connected: true,
    autoManaged: false,
    confirmed,
  };
}

function withSeats(
  hostConfirmed: boolean,
  otherConfirmed: boolean,
  overrides: Partial<RoomDetail> = {},
): RoomDetail {
  const base = makeRoom();
  const seats: SeatInfo[] = [
    seat(0, "host", "e2e_player_1", hostConfirmed),
    seat(1, "other", "e2e_player_2", otherConfirmed),
  ];
  for (let index = 2; index < 9; index++) {
    seats.push(seat(index, null, null, false));
  }
  return {
    ...base,
    status: "waiting",
    maxPlayers: 9,
    playerCount: 2,
    confirmedCount: Number(hostConfirmed) + Number(otherConfirmed),
    hostId: "host",
    smallBlind: 1,
    bigBlind: 2,
    seats,
    spectators: [],
    pendingSeatReservations: [],
    ...overrides,
  };
}

async function openTableAs(
  user: { id: string; username: string },
  room: RoomDetail,
) {
  const pinia = createPinia();
  setActivePinia(pinia);
  const auth = useAuthStore();
  auth.user = { id: user.id, username: user.username, points: 0 };
  const ws = useWebSocket();
  ws.connect();
  const sock = MockWebSocket.instances[MockWebSocket.instances.length - 1];
  sock.open();
  await router.push("/table/r1");
  const wrapper = mount(TableView, { global: { plugins: [pinia, router] } });
  sock.onmessage?.({
    data: JSON.stringify({ type: "room:state", payload: { room } }),
  });
  await nextTick();
  return { wrapper, sock };
}

function sendRoom(
  sock: { onmessage: ((event: { data: string }) => void) | null },
  room: RoomDetail,
) {
  sock.onmessage?.({
    data: JSON.stringify({ type: "room:state", payload: { room } }),
  });
}

function normalized(text: string): string {
  return text.replace(/\s+/g, " ").trim();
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
  await waitFor(
    () => h.scene.created > 0 || wrapper.find(".surface-notice").exists(),
  );
  await nextTick();
}

beforeEach(() => {
  setupBrowserMocks();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    {} as never,
  );
  h.scene.created = 0;
  fakeScene();
});

afterEach(() => {
  useWebSocket().disconnect();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("F3 非房主 waiting 提示：经典桌与 3D 同显，绝不出现 start-btn", () => {
  it("非房主已入座待确认（经典桌）：显示等待房主 + 进度，与房主提示互斥", async () => {
    const room = withSeats(true, false);
    const { wrapper } = await openTableAs(
      { id: "other", username: "e2e_player_2" },
      room,
    );
    const hint = wrapper.find(".nonhost-waiting-hint");
    expect(hint.exists()).toBe(true);
    expect(normalized(hint.text())).toBe(
      "等待房主（e2e_player_1）开始游戏（已确认 1 人 / 至少 2 人）",
    );
    expect(hint.attributes("role")).toBe("status");
    // 非房主没有开始按钮，也没有房主的 .start-hint。
    expect(wrapper.find(".start-btn").exists()).toBe(false);
    expect(wrapper.find(".start-hint").exists()).toBe(false);
    // 位置与 .start-hint 一致：表头上方、进入表体的文档流之前。
    expect(hint.element.parentElement?.classList.contains("table-page")).toBe(
      true,
    );
    const body = wrapper.find(".table-body").element;
    expect(hint.element.compareDocumentPosition(body) & 4).toBeTruthy();
    wrapper.unmount();
  });

  it("非房主在 3D 等待局：提示仍可见、在 3D 宿主外层上方，切回经典仍在且无 start-btn", async () => {
    const { wrapper } = await openTableAs(
      { id: "other", username: "e2e_player_2" },
      withSeats(true, false),
    );
    await enter3d(wrapper);
    expect(wrapper.find("[data-surface-mode='three']").exists()).toBe(true);
    expect(wrapper.find(".table-3d-status").exists()).toBe(true);

    const hint = wrapper.find(".nonhost-waiting-hint");
    expect(hint.exists()).toBe(true);
    expect(normalized(hint.text())).toContain("等待房主");
    expect(normalized(hint.text())).toContain("e2e_player_1");
    expect(normalized(hint.text())).toContain("已确认 1 人 / 至少 2 人");
    expect(wrapper.find(".start-btn").exists()).toBe(false);
    expect(wrapper.find(".start-hint").exists()).toBe(false);
    // 提示位于 3D 画布宿主之外、文档流中位于其上方：不被 HUD/状态条遮挡。
    expect(hint.element.closest(".table-surface")).toBeNull();
    const surface = wrapper.find(".table-surface").element;
    expect(hint.element.compareDocumentPosition(surface) & 4).toBeTruthy();

    await wrapper.find(".hud-classic").trigger("click");
    await nextTick();
    expect(wrapper.find("[data-surface-mode='classic']").exists()).toBe(true);
    expect(wrapper.find(".nonhost-waiting-hint").exists()).toBe(true);
    expect(wrapper.find(".start-btn").exists()).toBe(false);
    wrapper.unmount();
  });

  it("非房主在 waiting：即使已确认 2 人仍显示等待房主；hostName 缺失时退回纯文案", async () => {
    const { wrapper, sock } = await openTableAs(
      { id: "other", username: "e2e_player_2" },
      withSeats(true, true),
    );
    expect(normalized(wrapper.find(".nonhost-waiting-hint").text())).toBe(
      "等待房主（e2e_player_1）开始游戏（已确认 2 人）",
    );
    expect(wrapper.find(".start-btn").exists()).toBe(false);

    sendRoom(sock, withSeats(true, false, { hostId: "ghost" }));
    await nextTick();
    expect(normalized(wrapper.find(".nonhost-waiting-hint").text())).toBe(
      "等待房主开始游戏（已确认 1 人 / 至少 2 人）",
    );
    expect(wrapper.find(".nonhost-waiting-hint").text()).not.toContain("（）");

    sendRoom(sock, withSeats(false, false, { hostId: null }));
    await nextTick();
    expect(normalized(wrapper.find(".nonhost-waiting-hint").text())).toBe(
      "等待房主开始游戏（已确认 0 人 / 至少 2 人）",
    );
    expect(wrapper.find(".start-btn").exists()).toBe(false);
    wrapper.unmount();
  });

  it("观战非房主 waiting 也有等待提示且无 start-btn；进入 playing 后提示消失", async () => {
    const spectators: SpectatorInfo[] = [
      { userId: "watcher", username: "watcher" },
    ];
    const room = withSeats(true, false, {
      playerCount: 1,
      confirmedCount: 1,
      spectators,
      seats: [
        seat(0, "host", "e2e_player_1", true),
        ...Array.from({ length: 8 }, (_, i) => seat(i + 1, null, null)),
      ],
    });
    const { wrapper, sock } = await openTableAs(
      { id: "watcher", username: "watcher" },
      room,
    );
    const hint = wrapper.find(".nonhost-waiting-hint");
    expect(hint.exists()).toBe(true);
    expect(normalized(hint.text())).toBe(
      "等待房主（e2e_player_1）开始游戏（已确认 1 人 / 至少 2 人）",
    );
    expect(wrapper.find(".start-btn").exists()).toBe(false);
    expect(wrapper.find(".spectate-banner").exists()).toBe(true);

    sendRoom(sock, { ...room, status: "playing" });
    await nextTick();
    expect(wrapper.find(".nonhost-waiting-hint").exists()).toBe(false);
    expect(wrapper.find(".start-btn").exists()).toBe(false);
    wrapper.unmount();
  });
});

describe("F3 房主原有提示与权限保持不变", () => {
  it("房主两条原文案原样保留、不与 .nonhost-waiting-hint 同时出现，start-btn 禁用/启用正确", async () => {
    const { wrapper, sock } = await openTableAs(
      { id: "host", username: "e2e_player_1" },
      withSeats(false, false),
    );
    expect(wrapper.find(".nonhost-waiting-hint").exists()).toBe(false);
    const hint = wrapper.find(".start-hint");
    expect(hint.exists()).toBe(true);
    expect(normalized(hint.text())).toBe("请先确认你的带入再开始");
    const startBtn = wrapper.find(".start-btn");
    expect(startBtn.exists()).toBe(true);
    expect(startBtn.attributes("disabled")).toBeDefined();

    // 房主已确认，但只有 1 人确认 → 第二条原文案。
    sendRoom(sock, withSeats(true, false));
    await nextTick();
    expect(normalized(wrapper.find(".start-hint").text())).toBe(
      "至少需要 2 名玩家确认带入后才能开始（已确认 1）",
    );
    expect(wrapper.find(".start-btn").attributes("disabled")).toBeDefined();
    expect(wrapper.find(".nonhost-waiting-hint").exists()).toBe(false);

    // 切到 3D：房主提示仍在，非房主提示仍不出现。
    await enter3d(wrapper);
    expect(wrapper.find(".start-hint").exists()).toBe(true);
    expect(wrapper.find(".nonhost-waiting-hint").exists()).toBe(false);
    expect(wrapper.find(".start-btn").exists()).toBe(true);

    // 2 人确认 → 房主开始按钮可用，两条等待提示都不出现。
    sendRoom(sock, withSeats(true, true));
    await nextTick();
    expect(wrapper.find(".start-btn").exists()).toBe(true);
    expect(wrapper.find(".start-btn").attributes("disabled")).toBeUndefined();
    expect(wrapper.find(".start-hint").exists()).toBe(false);
    expect(wrapper.find(".nonhost-waiting-hint").exists()).toBe(false);
    wrapper.unmount();
  });

  it("源码约束：start-btn 仍在 isHost 模板块内，房主文案原样，非房主提示复制 .start-hint 流式样式", () => {
    const source = readFileSync(
      join(process.cwd(), "src/views/TableView.vue"),
      "utf8",
    );
    expect(source).toContain("请先确认你的带入再开始");
    expect(source).toMatch(/至少需要 2 名玩家确认带入后才能开始（已确认/);
    expect(source).toMatch(
      /v-if="game\.room\?\.status === 'waiting' && !canStart && isHost"/,
    );
    expect(source).toMatch(/v-if="showNonHostWaitingHint"/);
    expect(source).toMatch(/class="nonhost-waiting-hint"/);
    expect(source).toMatch(/room\?\.status === "waiting" && !isHost\.value/);

    const startIndex = source.indexOf('<button class="start-btn"');
    const hostBlock = source.indexOf(
      `<template v-if="isHost && game.room?.status === 'waiting'">`,
    );
    const hostBlockEnd = source.indexOf("</template>", hostBlock);
    expect(hostBlock).toBeGreaterThan(-1);
    expect(startIndex).toBeGreaterThan(hostBlock);
    expect(startIndex).toBeLessThan(hostBlockEnd);

    expect(source).toMatch(/\.start-hint,\s*\n\.nonhost-waiting-hint\s*\{/);
    expect(source).toMatch(/overflow-wrap:\s*anywhere;/);
  });
});
