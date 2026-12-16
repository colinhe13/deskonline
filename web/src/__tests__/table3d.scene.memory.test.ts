// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as THREE from "three";
import { createTable3DScene } from "../table3d/scene";
import type { Table3DModel } from "../table3d/types";

/**
 * B3 回归：`rebuild()` 每次快照全量重建，必须把「本轮创建的贴图」释放掉，
 * 只保留跨轮共享的材质（backMaterial / chipMaterials）。
 * 修前断言（活跃贴图随更新次数线性增长）必须先红，修后同断言通过。
 */

function makeModel(overrides: Partial<Table3DModel> = {}): Table3DModel {
  return {
    maxPlayers: 4,
    mySeatIndex: 0,
    pot: 400,
    phase: "flop",
    handNumber: 7,
    communityCards: [
      { rank: "K", suit: "spades" },
      { rank: "7", suit: "hearts" },
      { rank: "2", suit: "clubs" },
    ],
    totalChipsPlusPot: 8460,
    seats: [
      {
        seatIndex: 0,
        relativeIndex: 0,
        pose: { x: 0, z: 1.53, rotationY: Math.PI },
        userId: "me",
        username: "me",
        chips: 2000,
        bet: 200,
        folded: false,
        allIn: false,
        isDealer: true,
        isCurrent: false,
        isWinner: false,
        isMe: true,
        autoManaged: false,
        pendingLeave: false,
        reserved: false,
        cardBacks: 0,
        cards: [
          { rank: "A", suit: "spades" },
          { rank: "K", suit: "hearts" },
        ],
        selectable: false,
      },
      {
        seatIndex: 1,
        relativeIndex: 1,
        pose: { x: 0, z: -1.53, rotationY: 0 },
        userId: "other-1",
        username: "阿哲",
        chips: 2380,
        bet: 100,
        folded: false,
        allIn: false,
        isDealer: false,
        isCurrent: true,
        isWinner: false,
        isMe: false,
        autoManaged: false,
        pendingLeave: false,
        reserved: false,
        cardBacks: 2,
        cards: [],
        selectable: false,
      },
      {
        seatIndex: 2,
        relativeIndex: 2,
        pose: { x: -2.17, z: 0, rotationY: Math.PI / 2 },
        userId: "other-2",
        username: "小夏",
        chips: 1960,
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
        cardBacks: 2,
        cards: [],
        selectable: false,
      },
      {
        seatIndex: 3,
        relativeIndex: 3,
        pose: { x: 2.17, z: 0, rotationY: -Math.PI / 2 },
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
        selectable: true,
      },
    ],
    ...overrides,
  };
}

/** three 的贴图绘制依赖 2D 上下文；happy-dom 不提供，这里给一个记录调用的替身。 */
function stubCanvas2d(): void {
  const gradient = { addColorStop: () => undefined };
  const context = new Proxy(
    {},
    {
      get(_target, key) {
        if (key === "measureText") return () => ({ width: 12 });
        if (key === "createLinearGradient" || key === "createRadialGradient")
          return () => gradient;
        if (key === "getImageData")
          return () => ({ data: new Uint8ClampedArray(4) });
        if (key === "canvas") return null;
        return () => undefined;
      },
      set: () => true,
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as never,
  );
}

function fakeRenderer(): THREE.WebGLRenderer {
  return {
    setClearColor: () => undefined,
    setPixelRatio: () => undefined,
    setSize: () => undefined,
    render: () => undefined,
    dispose: () => undefined,
    forceContextLoss: () => undefined,
  } as unknown as THREE.WebGLRenderer;
}

beforeEach(() => {
  stubCanvas2d();
  // B2：场景会异步请求角色 GLB；本用例只测贴图生命周期，屏蔽真实网络请求（不影响任何断言）。
  vi.spyOn(globalThis, "fetch").mockRejectedValue(
    new TypeError("network disabled in unit test"),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("B3 贴图生命週期：连续快照更新不累积", () => {
  it("连续 20 次 update 后，活跃贴图数不增长且旧贴图已释放", () => {
    const canvas = document.createElement("canvas");
    const handle = createTable3DScene({
      canvas,
      model: makeModel(),
      onContextLost: () => undefined,
      createRenderer: () => fakeRenderer(),
    });

    const stats = handle.textureStats;
    expect(stats, "场景句柄需暴露贴图计数口").toBeTypeOf("function");
    const first = stats!();
    expect(first.roundLive).toBeGreaterThan(0);

    for (let i = 1; i <= 20; i += 1) {
      handle.update(makeModel({ pot: 400 + i, handNumber: 7 }));
    }

    const after = stats!();
    // 核心断言：活跃贴图数不随更新次数增长（修前会 6 → 126 线性增长）。
    expect(after.roundLive).toBe(first.roundLive);
    expect(after.roundCreated).toBeGreaterThan(first.roundCreated);
    // 每个旧贴图都被真正 dispose，而不是只丢引用。
    expect(after.roundDisposed).toBe(after.roundCreated - after.roundLive);

    handle.dispose();
    expect(stats!().roundLive).toBe(0);
  });

  it("跨轮共享贴图不被误删（backMaterial / chipMaterials 不重建）", () => {
    const canvas = document.createElement("canvas");
    const handle = createTable3DScene({
      canvas,
      model: makeModel(),
      onContextLost: () => undefined,
      createRenderer: () => fakeRenderer(),
    });
    const first = handle.textureStats!();

    for (let i = 1; i <= 20; i += 1) {
      handle.update(makeModel({ pot: 400 + i }));
    }

    const after = handle.textureStats!();
    expect(after.sharedCreated).toBe(first.sharedCreated);
    expect(after.sharedDisposed).toBe(0);
    expect(after.sharedLive).toBe(first.sharedLive);

    handle.dispose();
    expect(handle.textureStats!().sharedLive).toBe(0);
  });
});
