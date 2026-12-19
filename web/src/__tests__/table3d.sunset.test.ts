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
import { reservePoint, streetPoint, potCenter } from "../table3d/cashScene";
import { seatPose, TABLE_HALF_A, TABLE_HALF_B } from "../table3d/layout";
import { pledgeLayout, displayPledge } from "../table3d/pledges";
import { CHIP_TIERS } from "../table3d/chips";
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
  it("大额筹码分堆，堆高封顶", () => {
    expect(splitStack(131500).map((p) => p.count)).toEqual([4, 5, 6, 1]);
    for (const amount of [
      1,
      11,
      499,
      25000,
      250000,
      5000000,
      9987654321,
      Number.MAX_SAFE_INTEGER,
    ]) {
      expect(
        splitStack(amount).reduce(
          (sum, p) => sum + p.count * CHIP_TIERS[p.index].value,
          0,
        ),
      ).toBe(amount);
    }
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
  let camera: T.PerspectiveCamera;
  const renderer = {
    setClearColor: vi.fn(),
    setPixelRatio: vi.fn(),
    setSize: vi.fn(),
    render(s: T.Scene, c: T.PerspectiveCamera) {
      scene = s;
      camera = c;
    },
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
  return { handle, draw, camera: () => camera };
}
describe("真实场景图与交互状态", () => {
  it("竖屏九人全景金额不重叠，常规视角不会把屏外玩家夹到边缘", () => {
    const base = fixture();
    const bets = [3000, 8000, 2000, 5500, 8000, 8000, 3000, 4000, 8000];
    const model = {
      ...base,
      maxPlayers: 9,
      pot: 67500,
      seats: bets.map((bet, i) => ({
        ...base.seats[i === 0 ? 0 : 1]!,
        userId: "p" + i,
        seatIndex: i,
        relativeIndex: i,
        pose: seatPose(i, 9),
        bet,
      })),
      communityCards: Array.from({ length: 5 }, (_, i) => ({
        rank: String(i + 2),
        suit: "hearts",
      })),
      publicActions: [
        {
          action: "raise" as const,
          street: "flop",
          userId: "p5",
          amount: 5000,
          streetTotal: 8000,
        },
      ],
    };
    const { handle, draw } = sceneFor(model);
    try {
      vi.spyOn(window, "matchMedia").mockImplementation(
        (query) => ({ matches: query.includes("portrait") }) as MediaQueryList,
      );
      handle.resize(390, 500, 741);
      draw(1);
      expect(handle.betLabels!().length).toBeLessThan(9);
      handle.setCamera({ ...cameraState(0, false), overview: true });
      draw(600);
      const labels = handle.betLabels!();
      expect(labels).toHaveLength(9);
      for (const [i, a] of labels.entries()) {
        expect(a.x).toBeGreaterThanOrEqual(0);
        expect(a.x + a.width).toBeLessThanOrEqual(390);
        for (const b of labels.slice(i + 1)) {
          expect(
            a.x + a.width <= b.x ||
              b.x + b.width <= a.x ||
              Math.abs(a.y - b.y) >= 16,
          ).toBe(true);
        }
      }
    } finally {
      handle.dispose();
    }
  });

  it("筹码标签跟随推注、按座位显示累计金额，收池或结算后清空", () => {
    const m = fixture();
    const { handle, draw } = sceneFor(m);
    try {
      handle.resize(390, 500, 740);
      draw(20);
      expect(handle.betLabels?.()).toMatchObject([
        { seatIndex: 2, text: "100" },
      ]);
      const raised = {
        ...m,
        pot: m.pot + 800,
        seats: m.seats.map((s) =>
          s.seatIndex === 2 ? { ...s, chips: s.chips - 800, bet: 900 } : s,
        ),
      };
      handle.update(raised);
      draw(30);
      const first = handle.betLabels!()[0];
      draw(480);
      const final = handle.betLabels!();
      expect(final).toMatchObject([{ seatIndex: 2, text: "900" }]);
      expect(first).not.toEqual(final[0]);
      draw(520);
      expect(handle.betLabels!()).toBe(final);
      handle.update({
        ...raised,
        phase: "turn",
        seats: raised.seats.map((s) => ({ ...s, bet: 0 })),
      });
      draw(1250);
      expect(handle.betLabels!()).toEqual([]);
      handle.update({ ...raised, phase: "settled" });
      draw(1400);
      expect(handle.betLabels!()).toEqual([]);
    } finally {
      handle.dispose();
    }
  });

  it("公共牌共用切边几何，换装重建不释放，离桌只回收一次", () => {
    const m = {
      ...fixture(),
      communityCards: [
        { rank: "9", suit: "diamonds" },
        { rank: "A", suit: "clubs" },
      ],
    };
    const { handle, draw } = sceneFor(m);
    const geometry = () =>
      (draw(0).getObjectByName("board-card-0") as T.Mesh).geometry;
    const paper = geometry();
    const release = vi.spyOn(paper, "dispose");
    expect((draw(0).getObjectByName("board-card-1") as T.Mesh).geometry).toBe(
      paper,
    );
    handle.update({
      ...m,
      seats: m.seats.map((s) => ({
        ...s,
        avatar: {
          gender: "female",
          shirt: "stone",
          face: "oval",
          hair: "buns",
        },
      })),
    });
    expect(geometry()).toBe(paper);
    expect(release).not.toHaveBeenCalled();
    handle.dispose();
    expect(release).toHaveBeenCalledOnce();
  });
  it.each([4, 9])(
    "%i 人桌竖屏放大公共牌，按住看牌和回到横屏时恢复常规比例",
    (count) => {
      const { handle, draw, camera } = sceneFor({
        ...fixture(),
        maxPlayers: count,
        communityCards: Array.from({ length: 5 }, (_, i) => ({
          rank: String(i + 6),
          suit: "hearts",
        })),
      });
      let portrait = true;
      vi.spyOn(window, "matchMedia").mockImplementation(
        (query) =>
          ({
            matches: portrait && query.includes("portrait"),
          }) as MediaQueryList,
      );
      const scale = (ms: number) =>
        draw(ms).getObjectByName("board-card-0")!.parent!.scale.x;
      try {
        handle.resize(390, 410, 650);
        const enlarged = scale(0);
        expect(enlarged).toBeGreaterThan(1);
        expect(enlarged).toBeLessThanOrEqual(1.28);
        handle.setCamera(cameraState(0, true));
        expect(scale(350)).toBeCloseTo(1);
        handle.setCamera(cameraState(0, false));
        expect(scale(700)).toBeCloseTo(enlarged);
        // 竖屏近景的第五张牌不能被右边界裁切。
        for (const height of [410, 450, 485, 560]) {
          handle.resize(390, height, height + 240);
          const board = draw(715);
          board.updateMatrixWorld(true);
          const last = board.getObjectByName("board-card-4")!;
          const edge = new T.Box3()
            .setFromObject(last, true)
            .max.project(camera());
          expect(edge.x).toBeLessThan(0.97);
        }
        portrait = false;
        handle.resize(1280, 615, 751);
        expect(scale(730)).toBeCloseTo(1);
      } finally {
        handle.dispose();
      }
    },
  );
  it("翻公共牌期间不穿毡，刷新形象不跳帧，最终落平", () => {
    const base = { ...fixture(), phase: "flop", communityCards: [] };
    const { handle, draw } = sceneFor(base);
    const next = {
      ...base,
      communityCards: [
        { rank: "7", suit: "hearts" },
        { rank: "10", suit: "clubs" },
        { rank: "A", suit: "spades" },
      ],
    };
    handle.update(next);
    for (let ms = 0; ms <= 700; ms += 10) {
      const scene = draw(ms);
      for (let i = 0; i < 3; i++) {
        const card = scene.getObjectByName("board-card-" + i) as T.Mesh;
        if (ms < i * 95) {
          expect(card.visible).toBe(false);
          continue;
        }
        expect(card.visible).toBe(true);
        card.updateMatrixWorld(true);
        const bounds = new T.Box3().setFromObject(card, true);
        expect(bounds.min.y).toBeGreaterThan(0);
        if (ms === 230 && i === 0) {
          expect(card.rotation.y).toBeCloseTo(Math.PI / 2);
          handle.update({
            ...next,
            seats: next.seats.map((s) => ({
              ...s,
              avatar: {
                gender: "male",
                shirt: "stone",
                face: "round",
                hair: "short",
              },
            })),
          });
          expect(
            draw(ms).getObjectByName("board-card-0")!.rotation.y,
          ).toBeCloseTo(Math.PI / 2);
        }
        if (ms >= 660) expect(card.rotation.y).toBeCloseTo(0);
      }
    }
    handle.dispose();
  });
  it("二至九人桌每个方位及推注、收池、派彩的整摞筹码都在桌沿之内", () => {
    const seat = fixture().seats[0];
    const textures: T.Texture[] = [];
    const stacks = createStacks(textures);
    for (const value of [50000, 4999999, Number.MAX_SAFE_INTEGER]) {
      const stack = stacks.stack(new T.Group(), value, 0, 0);
      let radius = 0;
      for (const mesh of stack.children) {
        if (!(mesh instanceof T.InstancedMesh)) continue;
        const matrix = new T.Matrix4();
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, matrix);
          const center = new T.Vector3().setFromMatrixPosition(matrix);
          radius = Math.max(
            radius,
            Math.hypot(center.x, center.z) + matrix.getMaxScaleOnAxis() * 0.056,
          );
        }
        mesh.dispose();
      }
      for (let count = 2; count <= 9; count++) {
        for (let index = 0; index < count; index++) {
          const s = {
            ...seat,
            pose: seatPose(index, count),
            isMe: index === 0,
          };
          const points = [
            reservePoint(s),
            streetPoint(s),
            potCenter,
            reservePoint(s),
          ];
          for (let segment = 0; segment < 3; segment++) {
            for (let step = 0; step <= 10; step++) {
              const p = points[segment]
                .clone()
                .lerp(points[segment + 1], step / 10);
              expect(
                Math.hypot(p.x / TABLE_HALF_A, p.z / TABLE_HALF_B) +
                  (radius + 0.07) / TABLE_HALF_B,
              ).toBeLessThan(1);
            }
          }
        }
      }
    }
    stacks.dispose();
    textures.forEach((t) => t.dispose());
  });
  it("第一人称横转、俯仰和斜向转头只改变相机朝向，身体不随镜头滑动", () => {
    const { handle, draw, camera } = sceneFor(fixture());
    let ms = 0;
    for (const [w, h] of [
      [390, 590],
      [1280, 751],
      [536, 320],
    ]) {
      handle.resize(w, h);
      handle.setCamera(cameraState(0, false));
      const torso = draw((ms += 16)).getObjectByName("first-person-body")!;
      const body = torso.position.clone();
      const eye = camera().position.clone();
      const fov = camera().fov;
      const rotation = camera().quaternion.clone();
      for (const [yaw, tilt] of [
        [-1, 0],
        [1, 0],
        [0, 1.35],
        [0, -0.62],
        [0.8, 0.7],
        [-0.4, -0.3],
      ]) {
        handle.setCamera({ ...cameraState(yaw, false), tilt });
        draw((ms += 16));
        expect(camera().position).toEqual(eye);
        expect(camera().fov).toBe(fov);
        expect(torso.position).toEqual(body);
        expect(camera().quaternion.angleTo(rotation)).toBeGreaterThan(0.1);
      }
    }
    handle.dispose();
  });
  it("入桌等待到开局时从原有余额推盲注", () => {
    const m = fixture();
    const before = {
      ...m,
      handNumber: 0,
      phase: "waiting",
      pot: 0,
      seats: m.seats.map((s) => ({ ...s, bet: 0 })),
    };
    const { handle, draw } = sceneFor(before);
    const next = {
      ...before,
      handNumber: 1,
      phase: "preflop",
      pot: 150,
      seats: before.seats.map((s, i) => {
        const bet = i === 0 ? 50 : i === 1 ? 100 : 0;
        return { ...s, chips: s.chips - bet, bet };
      }),
    };
    handle.update(next);
    expect(draw(160).getObjectByName("push-host")?.visible).toBe(true);
    expect(draw(340).getObjectByName("street-final-host")?.visible).toBe(true);
    handle.dispose();
  });
  it("加注、跨街收池、平分和退回零头全过程可见面额守恒", () => {
    const m = fixture();
    const { handle, draw } = sceneFor(m);
    const total = m.seats.reduce((n, s) => n + s.chips, m.pot);
    const sample = (ms: number) => {
      const scene = draw(ms);
      let sum = 0;
      scene.traverseVisible((o) => {
        if (o instanceof T.InstancedMesh && o.name === "chip-stack")
          sum += o.count * o.userData.denomination;
      });
      expect(sum).toBe(total);
      return scene;
    };
    const raise = {
      ...m,
      pot: m.pot + 137,
      seats: m.seats.map((s) =>
        s.isMe ? { ...s, bet: 137, chips: s.chips - 137 } : s,
      ),
    };
    handle.update(raise);
    const start = sample(0).getObjectByName("push-host")!.position.clone();
    expect(
      sample(160).getObjectByName("push-host")!.position.distanceTo(start),
    ).toBeGreaterThan(0.05);
    const river = {
      ...raise,
      phase: "river",
      seats: raise.seats.map((s) => ({ ...s, bet: 0 })),
    };
    handle.update(river);
    for (let ms = 170; ms <= 1050; ms += 20) sample(ms);
    const settled = {
      ...river,
      phase: "settled",
      pot: 500,
      settlement: {
        winners: [
          { userId: "小夏", amount: 250 },
          { userId: "host", amount: 250 },
        ],
        refunds: [{ userId: "host", amount: 37 }],
      },
      seats: river.seats.map((s) => ({
        ...s,
        chips: s.chips + (s.isMe ? 287 : s.userId === "小夏" ? 250 : 0),
      })),
    };
    handle.update(settled);
    for (let ms = 1050; ms <= 2300; ms += 25) sample(ms);
    expect(sample(2301).getObjectByName("reserve-final-host")?.visible).toBe(
      true,
    );
    handle.dispose();
  });
  it("分奖只播一次，下一手顺序发牌且不显示牌面", () => {
    const m = fixture();
    const { handle, draw } = sceneFor(m);
    const settled = {
      ...m,
      phase: "settled",
      seats: m.seats.map((s) =>
        s.isMe ? { ...s, chips: s.chips + m.pot } : s,
      ),
      settlement: { winners: [{ userId: "host", amount: m.pot }] },
    };
    const total = m.seats.reduce((n, s) => n + s.chips, m.pot);
    function check(ms: number) {
      let sum = 0;
      draw(ms).traverseVisible((o) => {
        if (o instanceof T.InstancedMesh && o.name === "chip-stack")
          sum += o.count * o.userData.denomination;
      });
      expect(sum).toBe(total);
    }
    check(0);
    handle.update(settled);
    for (const ms of [0, 234, 329, 330, 485, 649, 650, 700]) check(ms);
    expect(draw(830).getObjectByName("payout-host")?.visible).toBe(true);
    for (const ms of [1000, 1179, 1180]) check(ms);
    expect(draw(1200).getObjectByName("payout-host")?.visible).toBe(false);
    handle.update(settled);
    expect(draw(1210).getObjectByName("payout-host")?.visible).toBe(false);
    handle.update({
      ...m,
      phase: "preflop",
      communityCards: [],
      handNumber: m.handNumber + 1,
    });
    expect(draw(1220).getObjectByName("muck")?.children.length).toBeGreaterThan(
      2,
    );
    expect(draw(1220).getObjectByName("private-back")!.position.y).toBeLessThan(
      0,
    );
    expect(
      draw(2600).getObjectByName("private-back")!.position.y,
    ).toBeGreaterThan(0);
    expect(draw(2600).getObjectByName("muck")?.visible).toBe(false);
    expect(draw(2600).getObjectByName("private-face")!.visible).toBe(false);
    handle.dispose();
  });
  it("低头看到自己且不偷看，弃牌获胜后自愿亮牌只翻一次", () => {
    const m = fixture();
    const { handle, draw } = sceneFor(m);
    handle.setCamera({ ...cameraState(0, false), tilt: 1.2 });
    expect(draw(30).getObjectByName("first-person-body")?.visible).toBe(true);
    expect(draw(30).getObjectByName("private-face")?.visible).toBe(false);
    const closed = { ...m, phase: "settled" };
    handle.update(closed);
    expect(draw(90).getObjectByName("winner-card")).toBeUndefined();
    const shown = {
      ...closed,
      seats: m.seats.map((s) =>
        s.isMe ? { ...s, publicCards: true, isWinner: true } : s,
      ),
    };
    handle.update(shown);
    expect(draw(95).getObjectByName("winner-card")!.rotation.x).toBeGreaterThan(
      1,
    );
    expect(
      draw(340).getObjectByName("winner-card")!.position.y,
    ).toBeGreaterThan(0.14);
    handle.update({ ...shown });
    expect(draw(710).getObjectByName("winner-card")!.rotation.x).toBeCloseTo(
      -Math.PI / 2,
    );
    expect(draw(850).getObjectByName("private-face")).toBeUndefined();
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
  it("每摞只含一种面额，拆摞仍保留全部筹码", () => {
    const textures: T.Texture[] = [];
    const stacks = createStacks(textures);
    for (const amount of [
      49_000,
      131_500,
      4_999_999,
      Number.MAX_SAFE_INTEGER,
    ]) {
      const stack = stacks.stack(new T.Group(), amount, 0, 0);
      const seen = new Map<string, number>();
      let total = 0;
      const matrix = new T.Matrix4();
      for (const mesh of stack.children) {
        if (!(mesh instanceof T.InstancedMesh)) continue;
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, matrix);
          const [x, y, z] = new T.Vector3()
            .setFromMatrixPosition(matrix)
            .toArray();
          const key = x + "," + z;
          const value = mesh.userData.denomination;
          expect(seen.get(key) ?? value).toBe(value);
          expect(y).toBeLessThan(13 * 0.015);
          seen.set(key, value);
          total += value;
        }
        mesh.dispose();
      }
      expect(total).toBe(amount);
    }
    stacks.dispose();
    textures.forEach((t) => t.dispose());
  });
  it("新部位和立体压牌器入池后均被托盘承托，不穿过桌毡", () => {
    for (const [slot, itemId] of [
      ["earring", "earring_ruby"],
      ["card_guard", "card_guard_fox"],
      ["headwear", "hat_moon"],
      ["outerwear", "outerwear_royal"],
      ["wrist", "wrist_jade"],
      ["eyewear", "eyewear_star"],
    ]) {
      const m = fixture();
      m.pledgedItems = [
        {
          instanceId: "new",
          itemId,
          name: "饰品",
          icon: "",
          slot,
          street: m.phase,
          value: 5000,
          pledgedByUserId: "host",
          pledgedByUsername: "我",
        },
      ];
      const before = pledgeLayout(m).get("new")!;
      const pooled = pledgeLayout({ ...m, phase: "turn" }).get("new")!;
      expect(pooled.pooled).toBe(true);
      const { group, update } = displayPledge(pooled, before, true, false);
      const item = group.getObjectByName("pledge-item")!;
      for (const ms of [0, 260, 600]) {
        update!(ms);
        group.updateMatrixWorld(true);
        const bounds = new T.Box3().setFromObject(item, true);
        expect(bounds.isEmpty()).toBe(false);
        expect(bounds.min.y).toBeGreaterThan(ms === 600 ? 0.021 : 0);
      }
    }
  });
  it("押物先在本人面前独立展示，换街滑入托盘，预留筹码位置", () => {
    const m = fixture();
    const { handle, draw } = sceneFor(m);
    const pledgedItems = [
      {
        instanceId: "cap",
        itemId: "hat_cap",
        icon: "",
        slot: "headwear",
        name: "棒球帽",
        street: m.phase,
        value: 700,
        pledgedByUserId: "host",
        pledgedByUsername: "我",
      },
    ];
    const posted = { ...m, pledgedItems, pot: m.pot + 700 };
    handle.update(posted);
    const table = draw(440);
    expect(table.getObjectByName("pledge-saucer")).toBeUndefined();
    const origin = table.getObjectByName("pledge-street")!.position.clone();
    expect(origin.z).toBeGreaterThan(0.35);
    const next = { ...posted, phase: "turn" };
    for (const model of [posted, next]) {
      const spot = pledgeLayout(model).get("cap")!;
      expect(spot.radius).toBeGreaterThan(0.14);
      expect(spot.position.distanceTo(potCenter)).toBeGreaterThan(
        spot.radius + 0.19,
      );
      for (const s of model.seats.filter((seat) => seat.userId)) {
        expect(spot.position.distanceTo(reservePoint(s))).toBeGreaterThan(
          spot.radius + 0.2,
        );
        expect(spot.position.distanceTo(streetPoint(s))).toBeGreaterThan(
          spot.radius + 0.15,
        );
      }
    }
    handle.update(next);
    expect(
      draw(440).getObjectByName("pledge-tray")!.position.equals(origin),
    ).toBe(true);
    expect(draw(440).getObjectByName("pledge-saucer")?.visible).toBe(false);
    expect(
      draw(730).getObjectByName("pledge-item")!.position.y,
    ).toBeGreaterThan(0.1);
    expect(draw(1100).getObjectByName("pledge-saucer")?.visible).toBe(true);
    expect(draw(1100).getObjectByName("pledge-tray")!.position.z).toBeLessThan(
      0,
    );
    handle.dispose();
  });
  it("一次快照同时押物与换街，仍先展示物品再上托盘", () => {
    const m = fixture();
    const { handle, draw } = sceneFor(m);
    const item = {
      instanceId: "w1",
      itemId: "wrist_submariner",
      name: "潜航者",
      slot: "wrist",
      value: 900,
      icon: "",
      street: m.phase,
      pledgedByUserId: "host",
      pledgedByUsername: "我",
    };
    handle.update({
      ...m,
      phase: "turn",
      pot: m.pot + 900,
      pledgedItems: [item],
    });
    expect(
      draw(170).getObjectByName("pledge-tray")!.position.z,
    ).toBeGreaterThan(0.35);
    expect(draw(170).getObjectByName("pledge-saucer")!.visible).toBe(false);
    expect(draw(610).getObjectByName("pledge-saucer")!.visible).toBe(true);
    expect(draw(610).getObjectByName("pledge-tray")!.position.z).toBeLessThan(
      0,
    );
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
