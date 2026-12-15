/// <reference types="node" />
// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as THREE from "three";
import { createTable3DScene } from "../table3d/scene";
import { resetAvatarStore } from "../table3d/avatarAssets";
import { seatPose } from "../table3d/layout";
import type {
  Table3DModel,
  Table3DSceneHandle,
  Table3DSceneOptions,
  Table3DSeat,
} from "../table3d/types";

/**
 * B2-fix F2：空位/预约位不再渲染文字名牌，但点击锚点与预约淡环仍在。
 * - 9 座 2 人：名牌只属于在座座位（本人视角渲染对手 1 张；旁观视角 2 张 = 在座人数）；
 * - 空位名牌贴图数 = 0（round 贴图只剩公共牌/手牌 + 在座名牌）；
 * - hitAnchors() 仍返回全部 9 个座位锚点，空位点击仍 emit('sit', seatIndex)；
 * - 预约空位保留 0x74efd1 青绿环（唯一可见提示）。
 */

const h = vi.hoisted(() => {
  const state: {
    created: Table3DSceneHandle | null;
    loader: () => Promise<{
      createTable3DScene: (o: Table3DSceneOptions) => Table3DSceneHandle;
    }>;
  } = {
    created: null,
    loader: async () => ({
      createTable3DScene: () => {
        throw new Error("loader impl unset");
      },
    }),
  };
  return state;
});

vi.mock("../table3d/loader", () => ({
  loadTable3DScene: () => h.loader(),
}));

const { default: Table3DScene } =
  await import("../components/table/three/Table3DScene.vue");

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

function makeSeat(
  seatIndex: number,
  userId: string | null,
  overrides: Partial<Table3DSeat> = {},
): Table3DSeat {
  const pose = seatPose(overrides.relativeIndex ?? seatIndex, 9);
  return {
    seatIndex,
    relativeIndex: seatIndex,
    pose,
    userId,
    username: userId,
    chips: userId ? 1500 : 0,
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
    cardBacks: userId ? 2 : 0,
    cards: [],
    selectable: false,
    ...overrides,
  };
}

interface NineSeatOptions {
  /** 旁观视角：mySeatIndex=null 且没有任何座位 isMe，两个在座玩家都渲染名牌。 */
  spectator?: boolean;
}

/** 9 座 2 人（座位 0 本人 + 座位 1 对手）；座位 2..7 空位；座位 8 预约空位。 */
function makeNineSeatTwoPlayerModel(
  options: NineSeatOptions = {},
): Table3DModel {
  const spectator = !!options.spectator;
  const seats: Table3DSeat[] = [
    makeSeat(0, "me", {
      isMe: !spectator,
      isDealer: true,
      relativeIndex: 0,
      pose: seatPose(0, 9),
      cards: [
        { rank: "A", suit: "spades" },
        { rank: "K", suit: "hearts" },
      ],
      cardBacks: 0,
    }),
    makeSeat(1, "other", {
      relativeIndex: 1,
      pose: seatPose(1, 9),
    }),
  ];
  for (let index = 2; index <= 7; index++) {
    seats.push(
      makeSeat(index, null, {
        relativeIndex: index,
        pose: seatPose(index, 9),
        selectable: true,
      }),
    );
  }
  seats.push(
    makeSeat(8, null, {
      relativeIndex: 8,
      pose: seatPose(8, 9),
      reserved: true,
      selectable: false,
    }),
  );
  return {
    maxPlayers: 9,
    mySeatIndex: spectator ? null : 0,
    pot: 400,
    phase: "flop",
    handNumber: 21,
    communityCards: [
      { rank: "K", suit: "spades" },
      { rank: "7", suit: "hearts" },
      { rank: "2", suit: "clubs" },
    ],
    totalChipsPlusPot: 8460,
    seats,
  };
}

function rectStub(width = 1000, height = 700): DOMRect {
  return {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    width,
    height,
    right: width,
    bottom: height,
    toJSON: () => ({}),
  } as DOMRect;
}

function makeScene(model: Table3DModel) {
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => rectStub();
  const scene = createTable3DScene({
    canvas,
    model,
    onContextLost: () => undefined,
    createRenderer: () => fakeRenderer(),
  });
  scene.resize(1000, 700);
  return scene;
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("waitFor timeout");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
    await nextTick();
  }
}

let scene: Table3DSceneHandle | null = null;

beforeEach(() => {
  resetAvatarStore();
  stubCanvas2d();
  // 角色 GLB 在本用例统一 404（占位人偶），不触网。
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response(null, {
        status: 404,
        statusText: "Not Found",
      }) as unknown as Response,
  );
  h.created = null;
  h.loader = async () => ({
    createTable3DScene: (options: Table3DSceneOptions) => {
      const created = createTable3DScene({
        ...options,
        createRenderer: () => fakeRenderer(),
      });
      h.created = created;
      return created;
    },
  });
});

afterEach(() => {
  scene?.dispose();
  scene = null;
  resetAvatarStore();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("F2 空位不再渲染名牌（9 座 2 人）", () => {
  it("本人视角：在座 2 人只渲染对手 1 张名牌，空位/预约名牌 = 0，锚点仍 9 个", () => {
    const model = makeNineSeatTwoPlayerModel();
    scene = makeScene(model);

    const stats = scene.labelStats!();
    expect(stats).toEqual({
      occupiedSeats: 2,
      renderedPlates: 1,
      emptySeatPlates: 0,
      reservedSeats: 1,
      anchors: 9,
    });

    // 名牌贴图只为在座非本人座位生成：公共牌 3 + 本人手牌 2 + 名牌 1 = 6 张。
    // 修复前空位会额外生成 7 张「空位」名牌贴图（共 13 张）。
    expect(scene.textureStats!().roundCreated).toBe(6);
    expect(scene.textureStats!().roundLive).toBe(6);

    // 快照重建只保留当前轮的贴图，空位依旧不产生名牌贴图。
    scene.update(model);
    expect(scene.textureStats!().roundCreated).toBe(12);
    expect(scene.textureStats!().roundLive).toBe(6);

    const anchors = scene.hitAnchors();
    expect(anchors).toHaveLength(9);
    expect(anchors.map((item) => item.seatIndex).sort((a, b) => a - b)).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7, 8],
    );
    for (const anchor of anchors) {
      expect(Number.isFinite(anchor.x)).toBe(true);
      expect(Number.isFinite(anchor.y)).toBe(true);
      expect(anchor.radius).toBe(46);
    }
  });

  it("旁观视角：9 座 2 人名牌数 = 在座人数 = 2，空位名牌 = 0", () => {
    const model = makeNineSeatTwoPlayerModel({ spectator: true });
    scene = makeScene(model);

    const stats = scene.labelStats!();
    expect(stats.occupiedSeats).toBe(2);
    expect(stats.renderedPlates).toBe(stats.occupiedSeats);
    expect(stats.renderedPlates).toBe(2);
    expect(stats.emptySeatPlates).toBe(0);
    expect(stats.reservedSeats).toBe(1);
    expect(stats.anchors).toBe(9);
    // 旁观视角无手牌：公共牌 3 + 两张在座名牌 = 5。
    expect(scene.textureStats!().roundCreated).toBe(5);
  });

  it("预约空位仍有可见提示：保留 0x74efd1 青绿环且不生成文字名牌", () => {
    scene = makeScene(makeNineSeatTwoPlayerModel());
    expect(scene.labelStats!().reservedSeats).toBe(1);
    expect(scene.labelStats!().emptySeatPlates).toBe(0);

    const source = readFileSync(
      join(process.cwd(), "src/table3d/scene.ts"),
      "utf8",
    );
    expect(source).toMatch(
      /color:\s*seat\.reserved\s*\?\s*0x74efd1\s*:\s*0x4b5570/,
    );
    // 空位分支只画环并直接 continue，不再走 plateTexture / plateGroup.add。
    expect(source).toMatch(/if\s*\(!seat\.userId\)\s*continue;/);
    expect(source).not.toMatch(/空位"\)/);
  });
});

describe("F2 空位点击仍可用", () => {
  it("9 座 2 人：点击真实 hitAnchors 投影出的空位锚点仍 emit('sit', seatIndex)", async () => {
    const rectSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect")
      .mockReturnValue(rectStub());
    const model = makeNineSeatTwoPlayerModel();
    const wrapper = mount(Table3DScene, { props: { model } });
    await waitFor(() => !!h.created && wrapper.find("canvas").exists());
    const canvas = wrapper.find("canvas");

    // 真实场景的锚点：全部 9 个座位，空位也有。
    const anchors = h.created!.hitAnchors();
    expect(anchors).toHaveLength(9);
    const emptySeat = anchors.find((item) => item.seatIndex === 2);
    expect(emptySeat).toBeTruthy();

    // 空位 2 可点：短按命中 → emit('sit', 2)。
    await canvas.trigger("pointerdown", {
      clientX: emptySeat!.x,
      clientY: emptySeat!.y,
      pointerId: 1,
    });
    await canvas.trigger("pointerup", {
      clientX: emptySeat!.x,
      clientY: emptySeat!.y,
      pointerId: 1,
    });
    expect(wrapper.emitted("sit")?.[0]).toEqual([2]);

    // 空位 3 同样可点（证明不是只留了一个特例锚点）。
    const anotherEmpty = anchors.find((item) => item.seatIndex === 3);
    await canvas.trigger("pointerdown", {
      clientX: anotherEmpty!.x,
      clientY: anotherEmpty!.y,
      pointerId: 2,
    });
    await canvas.trigger("pointerup", {
      clientX: anotherEmpty!.x,
      clientY: anotherEmpty!.y,
      pointerId: 2,
    });
    expect(wrapper.emitted("sit")?.[1]).toEqual([3]);

    // 预约空位 8（不可选）不 emit sit，但有独立锚点。
    const reserved = anchors.find((item) => item.seatIndex === 8);
    expect(reserved).toBeTruthy();
    await canvas.trigger("pointerdown", {
      clientX: reserved!.x,
      clientY: reserved!.y,
      pointerId: 3,
    });
    await canvas.trigger("pointerup", {
      clientX: reserved!.x,
      clientY: reserved!.y,
      pointerId: 3,
    });
    expect(wrapper.emitted("sit")).toHaveLength(2);

    wrapper.unmount();
    rectSpy.mockRestore();
  });
});
