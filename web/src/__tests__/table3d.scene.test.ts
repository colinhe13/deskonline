// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import Table3DScene from "../components/table/three/Table3DScene.vue";
import type {
  SeatAnchor,
  Table3DCameraState,
  Table3DModel,
  Table3DSceneHandle,
  Table3DSceneOptions,
} from "../table3d/types";

const h = vi.hoisted(() => {
  const scene = {
    created: 0,
    disposed: 0,
    loads: 0,
    updates: 0,
    renders: 0,
    resizes: 0,
    cameras: [] as Table3DCameraState[],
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
        throw new Error("loader impl not set");
      },
    }),
  };
  return { scene, loader };
});

vi.mock("../table3d/loader", () => ({
  loadTable3DScene: () => h.loader.impl(),
}));

function makeModel(overrides: Partial<Table3DModel> = {}): Table3DModel {
  return {
    maxPlayers: 4,
    mySeatIndex: 0,
    pot: 400,
    phase: "flop",
    handNumber: 7,
    communityCards: [{ rank: "K", suit: "spades" }],
    totalChipsPlusPot: 8460,
    seats: [
      {
        seatIndex: 0,
        relativeIndex: 0,
        pose: { x: 0, z: 1.53, rotationY: Math.PI },
        userId: "me",
        username: "me",
        chips: 2000,
        bet: 0,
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
        pose: { x: -2, z: 0, rotationY: 1 },
        userId: "other",
        username: "小夏",
        chips: 1960,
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
        pose: { x: 0, z: -1.53, rotationY: 0 },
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
      {
        seatIndex: 3,
        relativeIndex: 3,
        pose: { x: 2, z: 0, rotationY: -1 },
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
        reserved: true,
        cardBacks: 0,
        cards: [],
        selectable: false,
      },
    ],
    ...overrides,
  };
}

function resetSceneState() {
  h.scene.created = 0;
  h.scene.disposed = 0;
  h.scene.loads = 0;
  h.scene.updates = 0;
  h.scene.renders = 0;
  h.scene.resizes = 0;
  h.scene.cameras = [];
  h.scene.contextLost = null;
  h.scene.anchors = [{ seatIndex: 2, x: 100, y: 100, radius: 40 }];
}

function useFakeScene() {
  h.loader.impl = async () => {
    h.scene.loads += 1;
    return {
      createTable3DScene: (options: Table3DSceneOptions) => {
        h.scene.created += 1;
        h.scene.contextLost = options.onContextLost;
        return {
          update: () => {
            h.scene.updates += 1;
          },
          setCamera: (camera) => {
            h.scene.cameras.push(camera);
          },
          hitAnchors: () => h.scene.anchors,
          resize: () => {
            h.scene.resizes += 1;
          },
          render: () => {
            h.scene.renders += 1;
          },
          dispose: () => {
            h.scene.disposed += 1;
          },
        };
      },
    };
  };
}

async function mountScene(props: { overlayOpen?: boolean } = {}) {
  const wrapper = mount(Table3DScene, {
    props: { model: makeModel(), overlayOpen: props.overlayOpen ?? false },
    attachTo: document.body,
  });
  await nextTick();
  await Promise.resolve();
  await nextTick();
  return wrapper;
}

beforeEach(() => {
  resetSceneState();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    {} as never,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("B 四路故障注入：都回退并给出可继续游戏的信号", () => {
  it("导入失败 → import-failed，且不创建渲染器", async () => {
    h.loader.impl = async () => {
      throw new Error("chunk load failed");
    };
    const wrapper = await mountScene();
    expect(wrapper.emitted("fallback")?.[0]).toEqual(["import-failed"]);
    expect(h.scene.created).toBe(0);
    expect(wrapper.emitted("ready")).toBeUndefined();
    wrapper.unmount();
  });

  it("无 WebGL（getContext 返回 null）→ no-webgl，且不下载场景分包", async () => {
    useFakeScene();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const wrapper = await mountScene();
    expect(wrapper.emitted("fallback")?.[0]).toEqual(["no-webgl"]);
    // B2：探测在建包之前，无 WebGL 时不该产生任何 3D 分包请求。
    expect(h.scene.loads).toBe(0);
    expect(h.scene.created).toBe(0);
    wrapper.unmount();
  });

  it("只支持 WebGL 1 时直接回退，不下载 3D 分包", async () => {
    useFakeScene();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      (type: string) =>
        type === "webgl" ? ({} as WebGLRenderingContext) : null,
    );
    const wrapper = await mountScene();
    expect(wrapper.emitted("fallback")?.[0]).toEqual(["no-webgl"]);
    expect(h.scene.loads).toBe(0);
    wrapper.unmount();
  });

  it("上下文丢失 → context-lost，并释放已建场景", async () => {
    useFakeScene();
    const wrapper = await mountScene();
    expect(wrapper.emitted("ready")).toHaveLength(1);
    expect(h.scene.created).toBe(1);

    h.scene.contextLost?.();
    await nextTick();
    expect(wrapper.emitted("fallback")?.[0]).toEqual(["context-lost"]);
    expect(h.scene.disposed).toBe(1);
    wrapper.unmount();
  });

  it("超过 5 秒仍未就绪 → timeout，迟到成功不夺回画面", async () => {
    vi.useFakeTimers();
    // 场景模块 6 秒后才解析：先触发 5 秒超时，再验证迟到的成功被丢弃。
    h.loader.impl = async () => {
      await new Promise((resolve) => setTimeout(resolve, 6000));
      return {
        createTable3DScene: () => {
          h.scene.created += 1;
          return {
            update: () => {},
            setCamera: () => {},
            hitAnchors: () => [],
            resize: () => {},
            render: () => {},
            dispose: () => {
              h.scene.disposed += 1;
            },
          };
        },
      };
    };
    const wrapper = mount(Table3DScene, {
      props: { model: makeModel() },
      attachTo: document.body,
    });
    await nextTick();
    await vi.advanceTimersByTimeAsync(5001);
    await nextTick();
    expect(wrapper.emitted("fallback")?.[0]).toEqual(["timeout"]);

    // 迟到的模块解析不得再创建渲染器或发 ready。
    await vi.advanceTimersByTimeAsync(2000);
    await nextTick();
    expect(wrapper.emitted("ready")).toBeUndefined();
    expect(h.scene.created).toBe(0);
    wrapper.unmount();
  });

  it("回退后不再重试：同一挂载内不会再次加载场景", async () => {
    h.loader.impl = async () => {
      throw new Error("boom");
    };
    const wrapper = await mountScene();
    expect(wrapper.emitted("fallback")).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 30));
    await nextTick();
    expect(wrapper.emitted("fallback")).toHaveLength(1);
    expect(h.scene.created).toBe(0);
    wrapper.unmount();
  });
});

describe("B 卸载无残留", () => {
  it("卸载后停帧循环、解绑监听、释放场景与画布，重挂不叠加", async () => {
    useFakeScene();
    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");
    const docAdd = vi.spyOn(document, "addEventListener");
    const docRemove = vi.spyOn(document, "removeEventListener");
    const cancelSpy = vi.spyOn(window, "cancelAnimationFrame");

    const first = await mountScene();
    expect(first.find("canvas").exists()).toBe(true);
    expect(h.scene.renders).toBeGreaterThan(0);
    const windowAdds = addSpy.mock.calls.length;
    const docAdds = docAdd.mock.calls.length;

    first.unmount();
    expect(h.scene.disposed).toBe(1);
    expect(cancelSpy).toHaveBeenCalled();
    expect(addSpy.mock.calls.length - removeSpy.mock.calls.length).toBe(0);
    expect(docAdd.mock.calls.length - docRemove.mock.calls.length).toBe(0);
    expect(document.querySelectorAll("canvas")).toHaveLength(0);

    const second = await mountScene();
    second.unmount();
    expect(h.scene.created).toBe(2);
    expect(h.scene.disposed).toBe(2);
    // 第二轮没有叠加更多监听。
    expect(addSpy.mock.calls.length).toBe(windowAdds * 2);
    expect(docAdd.mock.calls.length).toBe(docAdds * 2);
    expect(addSpy.mock.calls.length - removeSpy.mock.calls.length).toBe(0);
  });
});

describe("B 点击与拖动：只认同点短按", () => {
  async function ready() {
    useFakeScene();
    const wrapper = await mountScene();
    await nextTick();
    return wrapper;
  }

  it("公共牌默认收起，只有主动点击才展开，换手复位", async () => {
    const wrapper = await ready();
    const button = () => wrapper.get(".mini-board");
    expect(button().attributes("aria-expanded")).toBe("false");
    await wrapper.get(".hud-overview").trigger("click");
    expect(wrapper.findAll(".mini-board span")).toHaveLength(0);
    await button().trigger("click");
    expect(button().text()).toContain("K♠");
    await wrapper.setProps({
      model: makeModel({
        phase: "turn",
        communityCards: [
          { rank: "K", suit: "spades" },
          { rank: "6", suit: "hearts" },
        ],
      }),
    });
    expect(button().text()).toContain("6♥");
    await button().trigger("click");
    expect(button().attributes("aria-expanded")).toBe("false");
    await button().trigger("click");
    await wrapper.setProps({ model: makeModel({ handNumber: 8 }) });
    expect(button().attributes("aria-expanded")).toBe("false");
    wrapper.unmount();
  });
  it("短按空位且可点 → 选座；短按已占位 → 查看画像", async () => {
    const wrapper = await ready();
    h.scene.anchors = [
      { seatIndex: 2, x: 100, y: 100, radius: 40 },
      { seatIndex: 1, x: 200, y: 100, radius: 40 },
    ];
    const canvas = wrapper.find("canvas");
    await canvas.trigger("pointerdown", {
      clientX: 100,
      clientY: 100,
      pointerId: 1,
    });
    await canvas.trigger("pointerup", {
      clientX: 102,
      clientY: 101,
      pointerId: 1,
    });
    expect(wrapper.emitted("sit")?.[0]).toEqual([2]);

    await canvas.trigger("pointerdown", {
      clientX: 200,
      clientY: 100,
      pointerId: 2,
    });
    await canvas.trigger("pointerup", {
      clientX: 200,
      clientY: 100,
      pointerId: 2,
    });
    expect(wrapper.emitted("show-profile")?.[0]).toEqual(["other"]);
    wrapper.unmount();
  });

  it("右拖超过 8px 向左看，不触发选座或画像", async () => {
    const wrapper = await ready();
    const canvas = wrapper.find("canvas");
    await canvas.trigger("pointerdown", {
      clientX: 100,
      clientY: 100,
      pointerId: 3,
    });
    await canvas.trigger("pointermove", {
      clientX: 140,
      clientY: 100,
      pointerId: 3,
    });
    await canvas.trigger("pointerup", {
      clientX: 140,
      clientY: 100,
      pointerId: 3,
    });
    expect(wrapper.emitted("sit")).toBeUndefined();
    expect(wrapper.emitted("show-profile")).toBeUndefined();
    const yaw = h.scene.cameras.at(-1)?.yaw ?? 0;
    expect(yaw).toBeLessThan(0);
    await canvas.trigger("pointerdown", {
      clientX: 140,
      clientY: 100,
      pointerId: 4,
    });
    await canvas.trigger("pointermove", {
      clientX: 60,
      clientY: 100,
      pointerId: 4,
    });
    await canvas.trigger("pointerup", {
      clientX: 60,
      clientY: 100,
      pointerId: 4,
    });
    expect(h.scene.cameras.at(-1)?.yaw).toBeCloseTo(-yaw, 6);
    wrapper.unmount();
  });

  it.each(["mouse", "touch"])(
    "%s 上拖低头、下拖抬头，水平朝向不变",
    async (pointerType) => {
      const wrapper = await ready();
      const canvas = wrapper.get("canvas");
      const point = { pointerId: 5, pointerType, clientX: 100, button: 0 };
      const yaw = h.scene.cameras.at(-1)?.yaw;
      await canvas.trigger("pointerdown", { ...point, clientY: 100 });
      await canvas.trigger("pointermove", { ...point, clientY: 60 });
      const down = h.scene.cameras.at(-1)!;
      expect(down.tilt).toBeGreaterThan(0);
      expect(down.yaw).toBe(yaw);
      await canvas.trigger("pointermove", { ...point, clientY: 140 });
      const up = h.scene.cameras.at(-1)!;
      expect(up.tilt).toBeCloseTo(-down.tilt!, 6);
      expect(up.yaw).toBe(yaw);
      await canvas.trigger("pointerup", { ...point, clientY: 140 });
      wrapper.unmount();
    },
  );

  it("按下与抬起落在不同座位 → 不触发任何操作", async () => {
    const wrapper = await ready();
    h.scene.anchors = [
      { seatIndex: 2, x: 100, y: 100, radius: 40 },
      { seatIndex: 1, x: 125, y: 100, radius: 40 },
    ];
    const canvas = wrapper.find("canvas");
    await canvas.trigger("pointerdown", {
      clientX: 100,
      clientY: 100,
      pointerId: 4,
    });
    await canvas.trigger("pointerup", {
      clientX: 122,
      clientY: 100,
      pointerId: 4,
    });
    expect(wrapper.emitted("sit")).toBeUndefined();
    expect(wrapper.emitted("show-profile")).toBeUndefined();
    wrapper.unmount();
  });

  it("弹层打开时不再响应点选，也不开始看牌", async () => {
    const wrapper = await ready();
    await wrapper.setProps({ overlayOpen: true });
    const canvas = wrapper.find("canvas");
    await canvas.trigger("pointerdown", {
      clientX: 100,
      clientY: 100,
      pointerId: 5,
    });
    await canvas.trigger("pointerup", {
      clientX: 100,
      clientY: 100,
      pointerId: 5,
    });
    expect(wrapper.emitted("sit")).toBeUndefined();
    // 看牌按钮在弹层打开时被拒绝
    await wrapper.find(".hud-peek").trigger("pointerdown");
    expect(wrapper.find(".hud-peek").classes()).not.toContain("is-active");
    wrapper.unmount();
  });

  it("全景看牌后保留全景，再次切换恢复默认视角", async () => {
    const wrapper = await ready();
    const wide = wrapper.find(".hud-overview");
    await wide.trigger("click");
    expect(wide.attributes("aria-pressed")).toBe("true");
    const peek = wrapper.find(".hud-peek");
    await peek.trigger("pointerdown");
    expect(h.scene.cameras.at(-1)).toMatchObject({ overview: true });
    await peek.trigger("pointerup");
    expect(h.scene.cameras.at(-1)).toMatchObject({ overview: true });
    await wide.trigger("click");
    expect(h.scene.cameras.at(-1)).toMatchObject({ overview: false });
    wrapper.unmount();
  });
  it("按住看牌只改相机，松开恢复默认取景，不写任何消息", async () => {
    const wrapper = await ready();
    const peekButton = wrapper.find(".hud-peek");
    await peekButton.trigger("pointerdown");
    expect(peekButton.classes()).toContain("is-active");
    const peekPitch = h.scene.cameras.at(-1)?.pitch ?? 0;
    expect(peekPitch).toBeGreaterThan(0.7);

    await peekButton.trigger("pointerup");
    const restored = h.scene.cameras.at(-1)?.pitch ?? 0;
    expect(restored).toBeLessThan(0.5);
    wrapper.unmount();
  });

  it("按住看牌跨到本人行动时保留原指针，另一根手指不能收牌", async () => {
    const wrapper = await ready();
    const button = wrapper.find(".hud-peek");
    const capture = vi.fn();
    Object.assign(button.element, {
      setPointerCapture: capture,
      hasPointerCapture: () => true,
    });
    await button.trigger("pointerdown", { pointerId: 7 });
    expect(capture).toHaveBeenCalledWith(7);
    const updated = makeModel();
    updated.seats.forEach((seat) => (seat.isCurrent = seat.isMe));
    await wrapper.setProps({ model: updated });
    await button.trigger("pointerleave", { pointerId: 7 });
    await button.trigger("pointerup", { pointerId: 9 });
    expect(wrapper.find(".hud-peek").element).toBe(button.element);
    expect(button.attributes("aria-pressed")).toBe("true");
    await button.trigger("pointerup", { pointerId: 7 });
    expect(button.attributes("aria-pressed")).toBe("false");
    wrapper.unmount();
  });

  it.each(["pointercancel", "lostpointercapture"])(
    "%s 时立即收牌，下一次可以重新按住",
    async (event) => {
      const wrapper = await ready();
      const button = wrapper.find(".hud-peek");
      await button.trigger("pointerdown", { pointerId: 5 });
      await button.trigger(event, { pointerId: 5 });
      expect(button.attributes("aria-pressed")).toBe("false");
      await button.trigger("pointerdown", { pointerId: 6 });
      expect(button.attributes("aria-pressed")).toBe("true");
      wrapper.unmount();
    },
  );
  it("弃牌时强制收牌并移除触点，全下仍可看牌，结算移除", async () => {
    const wrapper = await ready();
    await wrapper.find(".hud-peek").trigger("pointerdown", { pointerId: 2 });
    const next = makeModel();
    next.seats[0].folded = true;
    await wrapper.setProps({ model: next });
    expect(wrapper.find(".hud-peek").exists()).toBe(false);
    expect(wrapper.find(".hero-state").text()).toBe("已弃牌");
    expect(h.scene.cameras.at(-1)?.pitch).toBeLessThan(0.5);
    const allIn = makeModel();
    allIn.seats[0].allIn = true;
    await wrapper.setProps({ model: allIn });
    expect(wrapper.find(".hud-peek").exists()).toBe(true);
    await wrapper.setProps({ model: makeModel({ phase: "settled" }) });
    expect(wrapper.find(".hud-peek").exists()).toBe(false);
    wrapper.unmount();
  });
  it("只播最新操作，加注用累计，跟注用增量，不因重发或旧定时器闪退", async () => {
    const wrapper = await ready();
    vi.useFakeTimers();
    const raise = {
      street: "flop",
      userId: "other",
      action: "raise",
      amount: 6000,
      streetTotal: 8000,
    } as const;
    const call = {
      ...raise,
      userId: "me",
      action: "call",
      amount: 5000,
    } as const;
    const play = (publicActions: Table3DModel["publicActions"]) =>
      wrapper.setProps({ model: makeModel({ publicActions }) });
    await play([raise]);
    expect(wrapper.get(".notice-line").text()).toContain("小夏加注至8,000");
    await vi.advanceTimersByTimeAsync(1800);
    expect(wrapper.find(".notice-line").exists()).toBe(true);
    await play([raise, call]);
    expect(wrapper.findAll(".notice-line")).toHaveLength(1);
    expect(wrapper.get(".notice-line").text()).toContain("我跟注5,000");
    await vi.advanceTimersByTimeAsync(800);
    await play([raise, call]);
    expect(wrapper.find(".notice-line").exists()).toBe(true);
    await vi.advanceTimersByTimeAsync(701);
    expect(wrapper.find(".notice-line").exists()).toBe(false);
    await play([raise, call]);
    expect(wrapper.find(".notice-line").exists()).toBe(false);
    wrapper.unmount();
  });

  it("过牌不报零，换手、结算和重进不重放历史", async () => {
    const wrapper = await ready();
    const check = {
      street: "flop",
      userId: "other",
      action: "check",
      amount: 0,
      streetTotal: 0,
    } as const;
    await wrapper.setProps({ model: makeModel({ publicActions: [check] }) });
    expect(wrapper.get(".notice-line").text()).toBe("小夏过牌");
    const next = makeModel({ handNumber: 8, publicActions: [check] });
    await wrapper.setProps({ model: next });
    expect(wrapper.find(".notice-line").exists()).toBe(false);
    await wrapper.setProps({
      model: { ...next, publicActions: [check, { ...check, action: "fold" }] },
    });
    expect(wrapper.get(".notice-line").text()).toBe("小夏弃牌");
    await wrapper.setProps({ model: { ...next, phase: "settled" } });
    expect(wrapper.find(".action-notice").exists()).toBe(false);
    wrapper.unmount();
  });

  it("行动记录仅手动打开，区分投入与本轮累计", async () => {
    const wrapper = await ready();
    await wrapper.setProps({
      model: makeModel({
        publicActions: [
          {
            userId: "me",
            street: "preflop",
            action: "blind",
            amount: 500,
            streetTotal: 500,
          },
          {
            userId: "other",
            street: "preflop",
            action: "raise",
            amount: 2500,
            streetTotal: 2500,
          },
          {
            userId: "me",
            street: "preflop",
            action: "call",
            amount: 2000,
            streetTotal: 2500,
          },
        ],
      }),
    });
    expect(wrapper.find(".last-action").text()).toContain("记录");
    expect(wrapper.find(".action-entry").exists()).toBe(false);
    await wrapper.find(".last-action").trigger("click");
    const rows = wrapper.findAll(".roster .action-entry");
    expect(rows).toHaveLength(3);
    expect(rows[0].text()).toContain("跟注 +2,000");
    expect(rows[0].text()).toContain("本轮 2,500");
    expect(rows[1].text()).toContain("小夏");
    expect(rows[1].text()).toContain("加注 +2,500");
    await wrapper.setProps({ model: makeModel({ handNumber: 8 }) });
    expect(wrapper.find(".roster").exists()).toBe(false);
    wrapper.unmount();
  });
  it("换手与窗口失焦都会清掉看牌态", async () => {
    const wrapper = await ready();
    await wrapper.find(".hud-peek").trigger("pointerdown");
    expect(wrapper.find(".hud-peek").classes()).toContain("is-active");

    await wrapper.setProps({ model: makeModel({ handNumber: 8 }) });
    await nextTick();
    expect(wrapper.find(".hud-peek").classes()).not.toContain("is-active");

    await wrapper.find(".hud-peek").trigger("pointerdown");
    window.dispatchEvent(new Event("blur"));
    await nextTick();
    expect(wrapper.find(".hud-peek").classes()).not.toContain("is-active");
    wrapper.unmount();
  });

  it("从观战入座时不继承全景和偏航", async () => {
    const wrapper = await ready();
    await wrapper.find(".hud-overview").trigger("click");
    expect(h.scene.cameras.at(-1)?.overview).toBe(true);
    await wrapper.setProps({ model: makeModel({ mySeatIndex: null }) });
    await wrapper.find("canvas").trigger("pointerdown", {
      clientX: 100,
      clientY: 100,
      pointerId: 6,
    });
    await wrapper.find("canvas").trigger("pointermove", {
      clientX: 180,
      clientY: 100,
      pointerId: 6,
    });
    expect(h.scene.cameras.at(-1)?.yaw).toBeLessThan(0);
    await wrapper.setProps({ model: makeModel({ mySeatIndex: 2 }) });
    expect(h.scene.cameras.at(-1)).toMatchObject({ overview: false, yaw: 0 });
    wrapper.unmount();
  });

  it("同一 handNumber 下换身份（mySeatIndex 变）也会清掉看牌态", async () => {
    const wrapper = await ready();
    const peekButton = wrapper.find(".hud-peek");
    await peekButton.trigger("pointerdown");
    expect(peekButton.classes()).toContain("is-active");
    expect(h.scene.cameras.at(-1)?.pitch ?? 0).toBeGreaterThan(0.7);

    // 只换身份、牌局号不变：座位视角已变，看牌态必须立即失效。
    await wrapper.setProps({ model: makeModel({ mySeatIndex: 2 }) });
    await nextTick();

    expect(wrapper.find(".hud-peek").exists()).toBe(false);
    expect(h.scene.cameras.at(-1)?.pitch ?? 0).toBeLessThan(0.5);
    wrapper.unmount();
  });

  it("回正按钮：偏航在约 200ms 内回到 0", async () => {
    const wrapper = await ready();
    const canvas = wrapper.find("canvas");
    await canvas.trigger("pointerdown", {
      clientX: 100,
      clientY: 100,
      pointerId: 6,
    });
    await canvas.trigger("pointermove", {
      clientX: 180,
      clientY: 100,
      pointerId: 6,
    });
    await canvas.trigger("pointerup", {
      clientX: 180,
      clientY: 100,
      pointerId: 6,
    });
    expect(h.scene.cameras.at(-1)?.yaw).toBeCloseTo(-0.112, 3);

    await wrapper.find(".hud-reset").trigger("click");
    await new Promise((resolve) => setTimeout(resolve, 260));
    expect(h.scene.cameras.at(-1)?.yaw ?? 1).toBe(0);
    wrapper.unmount();
  });
});
