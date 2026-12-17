// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import * as T from "three";
import { useTablePresentation } from "../composables/useTablePresentation";
import { buildTable3DModel } from "../table3d/model";
import {
  cashLayout,
  cashPushed,
  checked,
  continuous,
  payoutRoutes,
} from "../table3d/motion";
import { createStacks, splitStack } from "../table3d/stacks";
import { bendCard } from "../table3d/hero";
import { createTable3DScene } from "../table3d/scene";
import { cameraState, resetYawAt, yawScale } from "../table3d/camera";
import { makeRoom, pokerUpdate } from "./table3d.fixtures";
import type { Table3DModel } from "../table3d/types";

function fixture() {
  const room = makeRoom();
  const pokerState = structuredClone(pokerUpdate.state);
  const view = useTablePresentation({
    room,
    pokerState,
    myUserId: "host",
    handResult: null,
  });
  return buildTable3DModel({
    ...pokerState,
    maxPlayers: room.maxPlayers,
    seats: view.mergedSeats.value,
    myUserId: "host",
    mySeatIndex: 0,
    isSeatSelectable: view.isSeatSelectable,
  });
}
afterEach(() => {
  vi.restoreAllMocks();
});

describe("第一人称牌桌的快照与实物", () => {
  it("底池、各家现金下注和跨街押物只计一次", () => {
    const model = fixture();
    const pledge = {
      instanceId: "a",
      itemId: "hat_cap",
      name: "帽子",
      icon: "",
      slot: "headwear",
      pledgedByUserId: "host",
      pledgedByUsername: "我",
      value: 1500,
      street: "flop",
    };
    model.pot = 12000;
    model.seats.forEach((s) => (s.bet = 0));
    model.seats[0].bet = 3500;
    model.pledgedItems = [
      pledge,
      { ...pledge, instanceId: "b", street: "preflop" },
    ];
    const cash = cashLayout(model);
    expect(cash.streetCash.get(0)).toBe(2000);
    expect(cash.potCash).toBe(7000);
    expect(model.pot).toBe(12000);
    expect(cashLayout({ ...model, phase: "settled" }).streetCash.get(0)).toBe(
      0,
    );
  });
  it("结算只使用已核对的公开分配，退回与转移的实物不再发等额现金", () => {
    const model = fixture();
    model.phase = "settled";
    model.pot = 30000;
    model.settlement = {
      winners: [
        { userId: "小夏", amount: 18000 },
        { userId: "host", amount: 12000 },
      ],
      refunds: [{ userId: "host", amount: 1500 }],
      itemSettlements: [
        {
          instanceId: "b",
          itemId: "hat_cap",
          name: "帽子",
          icon: "",
          fromUserId: "host",
          toUserId: "小夏",
          value: 1500,
          action: "transfer",
          reason: "pot",
        },
      ],
    };
    const routes = payoutRoutes(model)!;
    expect(routes.cash.get("小夏")).toBe(16500);
    expect(routes.cash.get("host")).toBe(13500);
    expect(routes.items.get("b")).toBe("小夏");
    expect(payoutRoutes({ ...model, phase: "turn" })).toBeNull();
    expect(payoutRoutes({ ...model, pot: 50000 })).toBeNull();
  });
  it("末次跟注即使换街清零仍能确认，押物部分不再推筹码", () => {
    const before = {
      ...fixture().seats[0],
      isCurrent: true,
      totalBet: 5000,
      chips: 30000,
      bet: 1000,
    };
    const after = {
      ...before,
      bet: 0,
      totalBet: 10000,
      pledgedValue: 1500,
      chips: 26500,
    };
    expect(cashPushed(before, after)).toBe(3500);
    expect(cashPushed(before, { ...after, chips: 27500 })).toBe(0);
    expect(cashPushed(before, { ...after, userId: "other" })).toBe(0);
    expect(cashPushed(before, before)).toBe(0);
  });
  it("缺少行动确认或弃牌均不会触发敲桌", () => {
    const before = { ...fixture().seats[0], isCurrent: true, hasActed: false };
    const after = { ...before, isCurrent: false, hasActed: true };
    expect(checked(before, after)).toBe(true);
    expect(checked(before, { ...after, hasActed: undefined })).toBe(false);
    expect(checked(before, { ...after, folded: true })).toBe(false);
  });
  it("换手、换人、换身份、公共牌回退时中断动作", () => {
    const m = fixture();
    expect(continuous(m, fixture())).toBe(true);
    for (const patch of [
      { handNumber: 99 },
      { mySeatIndex: null },
      { communityCards: [] },
      { seats: m.seats.slice().reverse() },
    ])
      expect(continuous(m, { ...m, ...patch })).toBe(false);
  });
  it("筹码砖按十万面额优先，堆高封顶", () => {
    expect(splitStack(131500).map((p) => p.count)).toEqual([1, 1, 1, 1, 1]);
    expect(splitStack(5000000)).toEqual([{ index: 0, count: 10 }]);
    expect(splitStack(0)).toEqual([]);
  });
  it("每次弯牌都固定远端且保持牌长，松开回到毡面", () => {
    const geo = new T.PlaneGeometry(0.21, 0.292, 4, 32);
    const pos = geo.attributes.position;
    for (const amount of [0, 0.5, 1, 0]) {
      bendCard(geo, amount);
      let length = 0;
      for (let k = 0; k < 160; k += 5)
        length += Math.hypot(
          pos.getY(k) - pos.getY(k + 5),
          pos.getZ(k) - pos.getZ(k + 5),
        );
      expect(length).toBeCloseTo(0.292, 5);
      expect(pos.getZ(160)).toBe(0);
      expect(pos.getY(160)).toBe(0);
      if (amount === 0) expect(pos.getY(0)).toBe(0);
      if (amount === 1) expect(pos.getY(0)).toBeGreaterThan(0.18);
    }
    geo.dispose();
  });
  it("九人桌能转向近邻，聚焦可跨过中线", () => {
    expect(yawScale(9, false)).toBeGreaterThan(yawScale(4, false));
    expect(resetYawAt(-0.6, 0, 0.6)).toBeCloseTo(-0.6);
    expect(resetYawAt(-0.6, 200, 0.6)).toBeCloseTo(0.6);
  });
});

function sceneFor(model: Table3DModel) {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  let scene: T.Scene;
  const renderer = {
    setClearColor: vi.fn(),
    render: (s: T.Scene) => (scene = s),
    dispose: vi.fn(),
    forceContextLoss: vi.fn(),
  } as unknown as T.WebGLRenderer;
  const handle = createTable3DScene({
    model,
    canvas: document.createElement("canvas"),
    createRenderer: () => renderer,
    onContextLost: vi.fn(),
  });
  function draw(ms: number) {
    now = ms;
    handle.render();
    return scene;
  }
  return { handle, draw };
}
describe("真实场景图与交互状态", () => {
  it("分奖只播一次，下一手顺序发牌且不显示牌面", () => {
    const m = fixture();
    const { handle, draw } = sceneFor(m);
    const settled = {
      ...m,
      phase: "settled",
      settlement: { winners: [{ userId: "host", amount: m.pot }] },
    };
    handle.update(settled);
    expect(draw(830).getObjectByName("payout-host")?.visible).toBe(true);
    expect(draw(1200).getObjectByName("payout-host")?.visible).toBe(false);
    handle.update(settled);
    expect(draw(1210).getObjectByName("payout-host")).toBeUndefined();
    handle.update({
      ...m,
      phase: "preflop",
      communityCards: [],
      handNumber: m.handNumber + 1,
    });
    expect(draw(1220).getObjectByName("private-back")!.position.y).toBeLessThan(
      0,
    );
    expect(
      draw(2600).getObjectByName("private-back")!.position.y,
    ).toBeGreaterThan(0);
    expect(draw(2600).getObjectByName("private-face")!.visible).toBe(false);
    handle.dispose();
  });
  it("只有本人按住才显示两张牌面，松开时立即隐藏", () => {
    const { handle, draw } = sceneFor(fixture());
    const visible = (ms: number) =>
      draw(ms)
        .getObjectsByProperty("name", "private-face")
        .filter((c) => c.visible);
    expect(visible(0)).toHaveLength(0);
    handle.setCamera(cameraState(0, true));
    expect(visible(320)).toHaveLength(2);
    handle.setCamera(cameraState(0, false));
    expect(visible(321)).toHaveLength(0);
    handle.update({ ...fixture(), mySeatIndex: null });
    handle.setCamera(cameraState(0, true));
    expect(visible(750)).toHaveLength(0);
    handle.dispose();
  });
  it("试穿退出后移除本人的展示模型和压牌器，不改快照", () => {
    const model = fixture();
    const { handle, draw } = sceneFor(model);
    handle.preview?.({
      ...model.seats[0],
      equippedItems: [
        {
          itemId: "card_guard_gold",
          instanceId: "preview",
          slot: "card_guard",
          price: 15000,
          name: "金",
          icon: "",
        },
      ],
    });
    expect(draw(10).getObjectByName("equipment-card_guard_gold")).toBeDefined();
    handle.preview?.(null);
    expect(
      draw(20).getObjectByName("equipment-card_guard_gold"),
    ).toBeUndefined();
    expect(model.seats[0].equippedItems).toEqual([]);
    handle.dispose();
  });
  it("跨轮阴影的几何只在整桌销毁时释放", () => {
    const textures: T.Texture[] = [];
    const stacks = createStacks(textures);
    const shade = stacks.shadow(new T.Group(), 0, 0, 1, 1);
    const spy = vi.spyOn(shade.geometry, "dispose");
    const stack = stacks.stack(new T.Group(), 125000, 0, 0);
    expect(
      stack.children.some(
        (o) => o instanceof T.Mesh && o.geometry === shade.geometry,
      ),
    ).toBe(true);
    expect(spy).not.toHaveBeenCalled();
    stacks.dispose();
    expect(spy).toHaveBeenCalledOnce();
    textures.forEach((t) => t.dispose());
  });
});
