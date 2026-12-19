/// <reference types="node" />
// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { dress, type AvatarMotion } from "../table3d/wardrobe";
import type { AvatarLease } from "../table3d/avatarAssets";
import { createTable3DScene } from "../table3d/scene";
import {
  getAvatarStoreStats,
  resetAvatarStore,
  subscribeAvatar,
} from "../table3d/avatarAssets";
import type { Table3DModel, Table3DSeat } from "../table3d/types";

/**
 * B2 角色资产运行时断言（真实 GLTFLoader 解析真实 GLB，只替换 fetch 为磁盘夹具）：
 * - 加载失败（404 / 解析失败）→ 占位人偶顶上、不崩、可观测信号、不循环重试；
 * - 真实加载 + 缓存复用：多次快照 / 重建座位不重复请求 GLB；
 * - 卸载释放：克隆材质/骨架/共享几何与贴图全部回收；
 * - 克隆必须走 SkeletonUtils.clone：两个克隆的骨骼 / 材质对象互不共享。
 */

// happy-dom 下 import.meta.url 是 http 协议，用 vitest 的 cwd（web/）定位磁盘夹具。
const AVATAR_DIR = join(process.cwd(), "public/table3d/avatars");

function glbBytes(file: string): ArrayBuffer {
  const buf = readFileSync(join(AVATAR_DIR, file));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

interface FetchPlan {
  [file: string]: "ok" | "404" | "garbage";
}

function installFetch(plan: FetchPlan) {
  const calls: string[] = [];
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      const file = url.split("?")[0].split("/").pop() ?? url;
      calls.push(file);
      const mode = plan[file] ?? "404";
      if (mode === "404") {
        return new Response(null, {
          status: 404,
          statusText: "Not Found",
        }) as unknown as Response;
      }
      if (mode === "garbage") {
        return new Response(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), {
          status: 200,
          headers: { "Content-Length": "8" },
        }) as unknown as Response;
      }
      const bytes = glbBytes(file);
      return new Response(bytes, {
        status: 200,
        headers: { "Content-Length": String(bytes.byteLength) },
      }) as unknown as Response;
    });
  return { calls, spy };
}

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
  return {
    seatIndex,
    avatar: {
      gender: seatIndex === 2 ? "female" : "male",
      shirt: "stone",
      face: "round",
      hair: seatIndex === 1 ? "curls" : "short",
    },
    relativeIndex: seatIndex,
    pose: { x: 0, z: -1.53, rotationY: 0 },
    userId,
    username: userId,
    chips: userId ? 1000 : 0,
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

function makeModel(seats: Table3DSeat[]): Table3DModel {
  return {
    maxPlayers: 9,
    mySeatIndex: 0,
    pot: 400,
    phase: "flop",
    handNumber: 21,
    communityCards: [
      { rank: "K", suit: "spades" },
      { rank: "7", suit: "hearts" },
      { rank: "2", suit: "clubs" },
    ],
    totalChipsPlusPot: 8460,
    seats: [
      makeSeat(0, "me", {
        isMe: true,
        isDealer: true,
        cards: [
          { rank: "A", suit: "spades" },
          { rank: "K", suit: "hearts" },
        ],
        cardBacks: 0,
      }),
      ...seats,
    ],
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("waitFor timeout");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

let handle: ReturnType<typeof createTable3DScene> | null = null;

function makeScene(model: Table3DModel) {
  const canvas = document.createElement("canvas");
  handle = createTable3DScene({
    canvas,
    model,
    onContextLost: () => undefined,
    createRenderer: () => fakeRenderer(),
  });
  return handle;
}

beforeEach(() => {
  resetAvatarStore();
  stubCanvas2d();
});

afterEach(() => {
  handle?.dispose();
  handle = null;
  resetAvatarStore();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("B2 真实加载 + 缓存复用：多次快照/重建座位不重复请求 GLB", () => {
  it.each(["generic", "leon", "azhe", "xiaoxia"])(
    "%s 换脸后下巴与领口保持小幅留白，转头不会改变头部支点",
    async (id) => {
      const file = id + ".glb";
      installFetch({ [file]: "ok" });
      const lease = await new Promise<AvatarLease | null>((resolve) =>
        subscribeAvatar("/table3d/avatars/" + file, resolve),
      );
      if (!lease) throw new Error("模型未加载");
      const slot: AvatarMotion = {
        lease,
        seat: makeSeat(1, "test"),
        tap: 0,
        reach: 0,
        foldProgress: 0,
      };
      const head = lease.root.getObjectByName("head")!;
      const bounds = (name: string) =>
        new THREE.Box3().setFromObject(lease.root.getObjectByName(name)!, true);
      try {
        for (const face of ["round", "oval", "square", "round"] as const) {
          slot.seat.avatar!.face = face;
          dress(slot);
          lease.root.updateMatrixWorld(true);
          const gap = bounds("part_head").min.y - bounds("part_torso").max.y;
          expect(gap).toBeGreaterThan(0.015);
          expect(gap).toBeLessThan(0.06);
        }
        const pivot = head.position.clone();
        slot.gaze = { target: 0.7, tilt: 0.51, until: 5000 };
        slot.pose?.(1);
        expect(head.rotation.y).toBeCloseTo(0.7);
        expect(head.position.equals(pivot)).toBe(true);
      } finally {
        slot.undoDress?.();
        lease.release();
      }
    },
  );

  it("空存档统一短发，玩家改发型和换座后按账号形象重新加载", async () => {
    installFetch({ "generic.glb": "ok", "xiaoxia.glb": "ok" });
    const alice = makeSeat(1, "alice", { avatar: undefined });
    const bob = makeSeat(2, "bob", { avatar: undefined });
    const scene = makeScene(makeModel([alice, bob]));
    await waitFor(() => scene.avatarStats!().loadedSeats === 2);
    expect(scene.avatarStats!().presetBySeat).toEqual({
      1: "generic",
      2: "generic",
    });
    alice.avatar = {
      gender: "female",
      shirt: "stone",
      hair: "buns",
      face: "oval",
    };
    scene.update(
      makeModel([
        { ...alice, seatIndex: 2 },
        { ...bob, seatIndex: 1 },
      ]),
    );
    await waitFor(() => scene.avatarStats!().loadedSeats === 2);
    expect(scene.avatarStats!().presetBySeat).toEqual({
      1: "generic",
      2: "xiaoxia",
    });
    expect(scene.avatarStats!().activeClones).toBe(2);
    scene.dispose();
  });
  it("根据发型加载 4 个对手：3 个 GLB 请求（通用只请求一次），20 次重建不增加", async () => {
    const { calls } = installFetch({
      "azhe.glb": "ok",
      "leon.glb": "ok",
      "generic.glb": "ok",
      "xiaoxia.glb": "ok",
    });
    const scene = makeScene(
      makeModel([
        makeSeat(1, "u1", { pose: { x: -2.1, z: 0, rotationY: 1.5 } }),
        makeSeat(2, "u2", { pose: { x: 0, z: -1.53, rotationY: 0 } }),
        makeSeat(3, "u3", { pose: { x: 1.2, z: -1.1, rotationY: -0.8 } }),
        makeSeat(4, "u4", { pose: { x: 2.1, z: 0, rotationY: -1.5 } }),
      ]),
    );
    await waitFor(() => scene.avatarStats!().loadedSeats === 4);
    const stats = scene.avatarStats!();
    expect(stats.loadedSeats).toBe(4);
    expect(stats.placeholderSeats).toBe(0);
    expect(stats.failedSeats).toBe(0);
    expect(stats.activeClones).toBe(4);
    expect(stats.presetBySeat).toEqual({
      1: "azhe",
      2: "leon",
      3: "generic",
      4: "generic",
    });
    // 3 个不同预设各一次；本人座位不画模型，绝不请求
    expect(calls.slice().sort()).toEqual([
      "azhe.glb",
      "generic.glb",
      "leon.glb",
    ]);
    expect(stats.requests).toBe(3);
    expect(stats.loads).toBe(3);

    // 连续 20 次快照（底池变化）→ 座位重建但不重新请求、不新增克隆
    for (let i = 1; i <= 20; i++) {
      scene.update(
        makeModel([
          makeSeat(1, "u1", { pose: { x: -2.1, z: 0, rotationY: 1.5 } }),
          makeSeat(2, "u2", { pose: { x: 0, z: -1.53, rotationY: 0 } }),
          makeSeat(3, "u3", { pose: { x: 1.2, z: -1.1, rotationY: -0.8 } }),
          makeSeat(4, "u4", { pose: { x: 2.1, z: 0, rotationY: -1.5 } }),
        ]),
      );
      scene.render();
    }
    const afterUpdates = scene.avatarStats!();
    expect(calls).toHaveLength(3);
    expect(afterUpdates.requests).toBe(3);
    expect(afterUpdates.activeClones).toBe(4);
    expect(afterUpdates.loadedSeats).toBe(4);

    // 4 号座离座（变空位）→ 释放该座位克隆但不影响其他座位、不重新请求
    scene.update(
      makeModel([
        makeSeat(1, "u1", { pose: { x: -2.1, z: 0, rotationY: 1.5 } }),
        makeSeat(2, "u2", { pose: { x: 0, z: -1.53, rotationY: 0 } }),
        makeSeat(3, "u3", { pose: { x: 1.2, z: -1.1, rotationY: -0.8 } }),
        makeSeat(4, null, { pose: { x: 2.1, z: 0, rotationY: -1.5 } }),
      ]),
    );
    const afterLeave = scene.avatarStats!();
    expect(afterLeave.loadedSeats).toBe(3);
    expect(afterLeave.activeClones).toBe(3);
    expect(afterLeave.requests).toBe(3);
    expect(calls).toHaveLength(3);

    // 整体卸载：克隆、缓存、共享几何/材质/骨架全部释放
    scene.dispose();
    handle = null;
    const store = getAvatarStoreStats();
    expect(store.activeClones).toBe(0);
    expect(store.cachedEntries).toBe(0);
    expect(store.disposedGeometries).toBeGreaterThan(0);
    expect(store.disposedMaterials).toBeGreaterThan(0);
    expect(store.disposedSkeletons).toBeGreaterThanOrEqual(3);
    expect(calls).toHaveLength(3);
  });

  it("克隆走 SkeletonUtils.clone：两个克隆的骨骼与材质对象互不共享", async () => {
    installFetch({ "azhe.glb": "ok" });
    const url = "/table3d/avatars/azhe.glb";
    const acquired = await new Promise<{
      a: Parameters<Parameters<typeof subscribeAvatar>[1]>[0];
      b: Parameters<Parameters<typeof subscribeAvatar>[1]>[0];
    }>((resolve) => {
      let a: Parameters<Parameters<typeof subscribeAvatar>[1]>[0] = null;
      const offA = subscribeAvatar(url, (lease) => {
        a = lease;
        offA();
      });
      const offB = subscribeAvatar(url, (lease) => {
        offB();
        resolve({ a, b: lease });
      });
    });
    expect(acquired.a).not.toBeNull();
    expect(acquired.b).not.toBeNull();
    const rootA = acquired.a!.root;
    const rootB = acquired.b!.root;
    const boneA = rootA.getObjectByName("eye_L");
    const boneB = rootB.getObjectByName("eye_L");
    expect(boneA).toBeDefined();
    expect(boneB).toBeDefined();
    expect(boneA).not.toBe(boneB);

    let skinnedA: THREE.SkinnedMesh | null = null;
    let skinnedB: THREE.SkinnedMesh | null = null;
    rootA.traverse((obj) => {
      if (!skinnedA && (obj as THREE.SkinnedMesh).isSkinnedMesh) {
        skinnedA = obj as THREE.SkinnedMesh;
      }
    });
    rootB.traverse((obj) => {
      if (!skinnedB && (obj as THREE.SkinnedMesh).isSkinnedMesh) {
        skinnedB = obj as THREE.SkinnedMesh;
      }
    });
    expect(skinnedA).not.toBeNull();
    expect(skinnedB).not.toBeNull();
    expect(skinnedA!.skeleton).not.toBe(skinnedB!.skeleton);
    expect(skinnedA!.material).not.toBe(skinnedB!.material);
    // 骨骼名称与骨架一致（统一挂点）
    expect(skinnedA!.skeleton.bones.some((bone) => bone.name === "mouth")).toBe(
      true,
    );

    acquired.a!.setOpacity(0.42);
    expect((skinnedA!.material as THREE.Material).opacity).toBeCloseTo(0.42, 5);
    expect((skinnedB!.material as THREE.Material).opacity).toBe(1);

    acquired.a!.release();
    expect(getAvatarStoreStats().activeClones).toBe(1);
    expect(getAvatarStoreStats().cachedEntries).toBe(1);
    acquired.b!.release();
    const store = getAvatarStoreStats();
    expect(store.activeClones).toBe(0);
    expect(store.cachedEntries).toBe(0);
    expect(store.disposedGeometries).toBeGreaterThan(0);
    expect(store.disposedSkeletons).toBeGreaterThanOrEqual(2);
    expect(store.disposedMaterials).toBeGreaterThan(0);
  });
});

describe("B2 加载失败回退：占位顶上、不崩、可观测、不循环重试", () => {
  it("GLB 404 与解析失败都回退占位，多轮更新不重试，牌桌仍可操作", async () => {
    const { calls } = installFetch({
      "azhe.glb": "404",
      "leon.glb": "garbage",
    });
    const seats = () => [makeSeat(1, "u1"), makeSeat(2, "u2")];
    const scene = makeScene(makeModel(seats()));
    await waitFor(() => scene.avatarStats!().failedSeats === 2);
    const stats = scene.avatarStats!();
    expect(stats.failures).toBe(2);
    expect(stats.loads).toBe(0);
    expect(stats.loadedSeats).toBe(0);
    expect(stats.placeholderSeats).toBe(2);
    expect(stats.failedSeats).toBe(2);
    expect(stats.activeClones).toBe(0);
    expect(calls.slice().sort()).toEqual(["azhe.glb", "leon.glb"]);

    // 反复快照 + 渲染：占位人偶顶上，不崩、不重复请求
    for (let i = 0; i < 5; i++) {
      scene.update(makeModel(seats()));
      scene.render();
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(calls).toHaveLength(2);
    expect(scene.avatarStats!().requests).toBe(2);
    expect(scene.avatarStats!().placeholderSeats).toBe(2);
    expect(scene.avatarStats!().failedSeats).toBe(2);

    // 座位暂时离开再回来：失败已记住，仍不重试
    scene.update(makeModel([makeSeat(2, "u2")]));
    expect(scene.avatarStats!().placeholderSeats).toBe(1);
    scene.update(makeModel(seats()));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls).toHaveLength(2);
    expect(scene.avatarStats!().requests).toBe(2);
    expect(scene.avatarStats!().failedSeats).toBe(2);
    expect(scene.avatarStats!().placeholderSeats).toBe(2);

    // 释放后不残留
    scene.dispose();
    handle = null;
    const store = getAvatarStoreStats();
    expect(store.activeClones).toBe(0);
    expect(store.cachedEntries).toBe(0);
    expect(store.failures).toBe(2);
  });

  it("成功与失败混排：只有失败的座位用占位，其余正常出模型", async () => {
    installFetch({
      "azhe.glb": "404",
      "leon.glb": "ok",
    });
    const scene = makeScene(makeModel([makeSeat(1, "u1"), makeSeat(2, "u2")]));
    await waitFor(
      () =>
        scene.avatarStats!().loadedSeats === 1 &&
        scene.avatarStats!().failedSeats === 1,
    );
    const stats = scene.avatarStats!();
    expect(stats.loadedSeats).toBe(1);
    expect(stats.placeholderSeats).toBe(1);
    expect(stats.activeClones).toBe(1);
    scene.render();
  });
});
