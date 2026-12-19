// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import itemIds from "../assets/wardrobe.json";
import * as THREE from "three";
import { decomposeChips } from "../table3d/chips";
import { buildTable3DModel } from "../table3d/model";
import { seatPose } from "../table3d/layout";
import { createItemPropMesh, outerwearStyleForItem } from "../table3d/props";
import { dress, type AvatarMotion } from "../table3d/wardrobe";
import { createTable3DScene } from "../table3d/scene";
import type { PresentationSeat } from "../composables/useTablePresentation";
import type { EquippedItemView } from "../stores/economy";
import type { PledgedItemInPot } from "../stores/game";
import type {
  Table3DModel,
  Table3DSceneHandle,
  Table3DSeat,
} from "../table3d/types";
import { resetAvatarStore } from "../table3d/avatarAssets";

const ITEMS: EquippedItemView[] = [
  {
    instanceId: "hat-1",
    itemId: "hat_cap",
    name: "潮牌鸭舌帽",
    slot: "headwear",
    price: 1_500,
    icon: "🧢",
  },
  {
    instanceId: "eye-1",
    itemId: "eyewear_designer",
    name: "设计师潮牌墨镜",
    slot: "eyewear",
    price: 6_000,
    icon: "👓",
  },
  {
    instanceId: "coat-1",
    itemId: "outerwear_leather",
    name: "机车皮夹克",
    slot: "outerwear",
    price: 12_000,
    icon: "🧥",
  },
  {
    instanceId: "watch-1",
    itemId: "wrist_submariner",
    name: "潜航者名表",
    slot: "wrist",
    price: 100_000,
    icon: "⏱️",
  },
  {
    instanceId: "guard-1",
    itemId: "card_guard_gold",
    name: "纯金龙纹压牌器",
    slot: "card_guard",
    price: 15_000,
    icon: "🐉",
  },
];

function makePledged(
  index: number,
  overrides: Partial<PledgedItemInPot> = {},
): PledgedItemInPot {
  const itemId = index % 2 === 0 ? "eyewear_gold" : "wrist_submariner";
  return {
    instanceId: `pledged-${index}`,
    itemId,
    name: itemId === "eyewear_gold" ? "金丝奢华墨镜" : "潜航者名表",
    icon: itemId === "eyewear_gold" ? "✨" : "⏱️",
    slot: itemId === "eyewear_gold" ? "eyewear" : "wrist",
    value: 18_000 * (index + 1),
    pledgedByUserId: "other-1",
    pledgedByUsername: "阿哲",
    street: "preflop",
    ...overrides,
  };
}

function seatOf(
  seatIndex: number,
  overrides: Partial<Table3DSeat> = {},
): Table3DSeat {
  const relativeIndex = overrides.relativeIndex ?? seatIndex;
  return {
    seatIndex,
    relativeIndex,
    pose: seatPose(relativeIndex, 4),
    userId: `user-${seatIndex}`,
    username: `玩家${seatIndex}`,
    chips: 100_000,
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
    ...overrides,
  };
}

function makeModel(overrides: Partial<Table3DModel> = {}): Table3DModel {
  return {
    maxPlayers: 4,
    mySeatIndex: 0,
    pot: 400,
    phase: "flop",
    handNumber: 1,
    communityCards: [
      { rank: "K", suit: "spades" },
      { rank: "7", suit: "hearts" },
      { rank: "2", suit: "clubs" },
    ],
    totalChipsPlusPot: 400_000,
    seats: [
      seatOf(0, {
        userId: "me",
        username: "me",
        isMe: true,
        relativeIndex: 0,
        pose: seatPose(0, 4),
        cardBacks: 0,
        cards: [
          { rank: "A", suit: "spades" },
          { rank: "K", suit: "hearts" },
        ],
      }),
      seatOf(1, {
        userId: "ai-1",
        username: "AI_XiaoMei",
        isAi: true,
        relativeIndex: 1,
        pose: seatPose(1, 4),
      }),
    ],
    myUserId: "me",
    pledgedItems: [],
    ...overrides,
  };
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

let scene: Table3DSceneHandle | null = null;

function makeScene(model: Table3DModel): Table3DSceneHandle {
  const canvas = document.createElement("canvas");
  scene = createTable3DScene({
    canvas,
    model,
    onContextLost: () => undefined,
    createRenderer: () => fakeRenderer(),
  });
  return scene;
}

beforeEach(() => {
  resetAvatarStore();
  stubCanvas2d();
  vi.spyOn(globalThis, "fetch").mockRejectedValue(
    new TypeError("network disabled in unit test"),
  );
});

afterEach(() => {
  scene?.dispose();
  scene = null;
  resetAvatarStore();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("slice 4 chip tier decomposition", () => {
  it("常见买入拆成多摞圆筹码，渲染前后总额一致", () => {
    for (const value of [50000, 250000]) {
      const buckets = decomposeChips(value);
      expect(buckets.length).toBeGreaterThanOrEqual(3);
      expect(buckets.reduce((sum, b) => sum + b.count * b.tier.value, 0)).toBe(
        value,
      );
      expect(buckets.every((b) => b.tier.key.startsWith("chip_"))).toBe(true);
    }
  });

  it("decomposes 1,500 and falls back to small chips for tiny amounts", () => {
    const medium = decomposeChips(1_500);
    expect(medium.find((b) => b.tier.key === "chip_1k")?.count).toBe(1);
    expect(medium.find((b) => b.tier.key === "chip_500")?.count).toBe(1);

    const tiny = decomposeChips(400);
    expect(tiny.length).toBeGreaterThan(0);
    expect(tiny[0].tier.key).toBe("chip_small");
    expect(tiny[0].count).toBe(8);
    expect(decomposeChips(0)).toEqual([]);
  });
});

describe("slice 4 model passthrough", () => {
  it("removes pledged equipped items from the character and keeps them in model.pledgedItems", () => {
    const pledged = makePledged(0, {
      instanceId: "watch-1",
      pledgedByUserId: "user-1",
      pledgedByUsername: "玩家1",
      value: 100_000,
    });
    const seats: PresentationSeat[] = [
      {
        index: 0,
        userId: "me",
        username: "me",
        chips: 100_000,
        buyIn: 100_000,
        connected: true,
        autoManaged: false,
        confirmed: true,
        bet: 0,
        folded: false,
        allIn: false,
        isDealer: false,
        cards: [],
        showBacks: false,
        isMe: true,
        isHost: true,
        isCurrent: false,
        isWinner: false,
        equippedItems: ITEMS,
        isBroke: true,
        isAi: false,
      },
    ];
    const model = buildTable3DModel({
      seats,
      maxPlayers: 2,
      myUserId: "me",
      mySeatIndex: 0,
      pot: 1_000,
      phase: "flop",
      handNumber: 1,
      communityCards: [],
      pledgedItems: [pledged],
      isSeatSelectable: () => false,
    });
    const hero = model.seats[0];
    expect(model.myUserId).toBe("me");
    expect(model.pledgedItems).toEqual([pledged]);
    expect(hero.isBroke).toBe(true);
    expect(hero.isAi).toBe(false);
    expect(hero.equippedItems?.some((i) => i.instanceId === "watch-1")).toBe(
      false,
    );
    expect(hero.equippedItems).toHaveLength(ITEMS.length - 1);
  });
});

describe("slice 4 3D economy scene", () => {
  it("mounts worn props and counts AI trophies, reclaimable pledge trays, chips, and broke seats", () => {
    const fullModel = makeModel({
      pot: 350_000,
      seats: [
        seatOf(0, {
          userId: "me",
          username: "me",
          isMe: true,
          relativeIndex: 0,
          pose: seatPose(0, 4),
          cardBacks: 0,
          equippedItems: [ITEMS[3], ITEMS[4]],
        }),
        seatOf(1, {
          userId: "ai-1",
          username: "AI_XiaoMei",
          isAi: true,
          relativeIndex: 1,
          pose: seatPose(1, 4),
          equippedItems: [
            ...ITEMS.slice(0, 4),
            {
              instanceId: "trophy-1",
              itemId: "eyewear_gold",
              name: "金丝奢华墨镜",
              slot: "eyewear",
              price: 18_000,
              icon: "✨",
              originalOwnerName: "alice",
            },
          ],
        }),
      ],
      pledgedItems: [
        makePledged(0, {
          instanceId: "p1",
          originalOwnerId: "me",
          originalOwnerName: "me",
          pledgedByUserId: "ai-1",
          pledgedByUsername: "AI_XiaoMei",
          value: 18_000,
        }),
        makePledged(1, { instanceId: "p2", value: 100_000 }),
        makePledged(2, {
          instanceId: "p3",
          originalOwnerId: "someone",
          originalOwnerName: "someone",
          value: 250_000,
        }),
      ],
    });
    const handle = makeScene(fullModel);
    const stats = handle.economy3DStats!();
    expect(stats.wornPropCount).toBeGreaterThan(0);
    expect(stats.potPledgedPropCount).toBe(3);
    expect(stats.reclaimablePotCount).toBe(1);
    expect(stats.chipMeshCount).toBeGreaterThanOrEqual(3);
    expect(stats.brokeSeatCount).toBe(0);

    const tenPledged = Array.from({ length: 10 }, (_, index) =>
      makePledged(index, { instanceId: `many-${index}` }),
    );
    handle.update(makeModel({ ...fullModel, pledgedItems: tenPledged }));
    expect(handle.economy3DStats!().potPledgedPropCount).toBe(10);

    const brokeModel = makeModel({
      pot: 0,
      seats: [
        seatOf(0, {
          userId: "me",
          username: "me",
          isMe: true,
          relativeIndex: 0,
          pose: seatPose(0, 4),
          cardBacks: 0,
        }),
        seatOf(1, {
          userId: "ai-1",
          username: "AI_XiaoMei",
          isAi: true,
          relativeIndex: 1,
          pose: seatPose(1, 4),
          isBroke: true,
          equippedItems: ITEMS,
        }),
      ],
    });
    handle.update(brokeModel);
    const brokeStats = handle.economy3DStats!();
    expect(brokeStats.brokeSeatCount).toBe(1);
    expect(brokeStats.wornPropCount).toBe(0);
  });

  it("keeps the reconstructed props and textures leak-free across 20 alternating updates", () => {
    const full = makeModel({
      pot: 350_000,
      seats: [
        seatOf(0, {
          userId: "me",
          username: "me",
          isMe: true,
          relativeIndex: 0,
          pose: seatPose(0, 4),
          cardBacks: 0,
          equippedItems: [ITEMS[3], ITEMS[4]],
          cards: [
            { rank: "A", suit: "spades" },
            { rank: "K", suit: "hearts" },
          ],
        }),
        seatOf(1, {
          userId: "ai-1",
          username: "AI_XiaoMei",
          isAi: true,
          relativeIndex: 1,
          pose: seatPose(1, 4),
          equippedItems: ITEMS,
        }),
      ],
      pledgedItems: Array.from({ length: 8 }, (_, i) =>
        makePledged(i, { instanceId: `alt-${i}` }),
      ),
    });
    const broke = makeModel({
      pot: 0,
      seats: [
        seatOf(0, {
          userId: "me",
          username: "me",
          isMe: true,
          relativeIndex: 0,
          pose: seatPose(0, 4),
          cardBacks: 0,
          cards: [
            { rank: "A", suit: "spades" },
            { rank: "K", suit: "hearts" },
          ],
        }),
        seatOf(1, {
          userId: "ai-1",
          username: "AI_XiaoMei",
          isAi: true,
          relativeIndex: 1,
          pose: seatPose(1, 4),
          isBroke: true,
          equippedItems: ITEMS,
        }),
      ],
      pledgedItems: [],
    });
    const handle = makeScene(full);
    const baseline = handle.textureStats!().roundLive;
    for (let i = 0; i < 20; i++) {
      handle.update(i % 2 === 0 ? broke : full);
      expect(handle.textureStats!().roundLive).toBe(baseline);
    }
    handle.dispose();
    scene = null;
    expect(handle.textureStats!().roundLive).toBe(0);
    expect(handle.textureStats!().sharedLive).toBe(0);
  });
});

describe("slice 4 props", () => {
  it("试穿礼服只替换前臂材质，卸下后恢复短袖和皮肤", () => {
    const root = new THREE.Group();
    root.name = "torso";
    const skin = new THREE.MeshStandardMaterial({ name: "skin" });
    const fabric = new THREE.MeshStandardMaterial({ name: "top" });
    const cuff = new THREE.Mesh(
      undefined,
      new THREE.MeshStandardMaterial({ name: "cuff" }),
    );
    const hand = new THREE.Mesh(undefined, skin);
    const arms = ["L", "R"].map((side) => {
      const arm = new THREE.Mesh(undefined, skin);
      arm.name = "part_elbow_" + side;
      return arm;
    });
    root.add(...arms, hand, cuff, new THREE.Mesh(undefined, fabric));
    const slot: AvatarMotion = {
      seat: seatOf(1, {
        equippedItems: [{ ...ITEMS[2], itemId: "outerwear_royal" }],
      }),
      lease: { root, url: "test", release: vi.fn(), setOpacity: vi.fn() },
      reach: 0,
      tap: 0,
      foldProgress: 0,
    };
    dress(slot);
    for (const arm of arms) expect(arm.material).toBe(fabric);
    expect(hand.material).toBe(skin);
    expect(cuff.visible).toBe(false);
    expect(root.getObjectByName("prop-outerwear_royal-worn")).toBeDefined();
    slot.seat = seatOf(1);
    dress(slot);
    for (const arm of arms) expect(arm.material).toBe(skin);
    expect(cuff.visible).toBe(true);
    expect(root.getObjectByName("prop-outerwear_royal-worn")).toBeUndefined();
  });
  it("builds all 32 items with only PBR MeshStandardMaterial and no textures", () => {
    const info = outerwearStyleForItem("outerwear_suit");
    expect(info?.top).toBe(0x1c2d4a);
    expect(new Set(itemIds).size).toBe(32);
    for (const itemId of itemIds) {
      for (const mode of ["worn", "pot"] as const) {
        const prop = createItemPropMesh(itemId, mode);
        const bounds = new THREE.Box3().setFromObject(prop, true);
        expect(bounds.isEmpty()).toBe(false);
        if (itemId.startsWith("card_guard_")) {
          expect(bounds.min.y).toBeCloseTo(0, 4);
          expect(
            Math.max(-bounds.min.x, bounds.max.x, -bounds.min.z, bounds.max.z),
          ).toBeLessThanOrEqual(0.058);
        }
        let meshes = 0;
        prop.traverse((node) => {
          const mesh = node as THREE.Mesh;
          if (!mesh.isMesh) return;
          meshes += 1;
          const mats = Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material];
          for (const mat of mats) {
            const standard = mat as THREE.MeshStandardMaterial;
            expect(standard.isMeshStandardMaterial).toBe(true);
            expect((mat as THREE.MeshStandardMaterial).map ?? null).toBeNull();
          }
        });
        expect(meshes).toBeGreaterThan(0);
      }
    }
  });
});
