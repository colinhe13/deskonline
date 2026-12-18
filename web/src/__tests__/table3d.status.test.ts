/// <reference types="node" />
// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import router from "../router";
import { useWebSocket } from "../composables/useWebSocket";
import type { Table3DSceneHandle, Table3DSceneOptions } from "../table3d/types";
import { formatBlinds, formatPot, phaseLabel } from "../table3d/status";
import {
  openTableView,
  pokerUpdate,
  setupBrowserMocks,
} from "./table3d.fixtures";

const h = vi.hoisted(() => {
  const scene = { created: 0, disposed: 0 };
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
const { default: Table3DStatusBar } =
  await import("../components/table/three/Table3DStatusBar.vue");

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
        dispose: () => {
          h.scene.disposed += 1;
        },
      };
    },
  });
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

async function waitFor3d(wrapper: ReturnType<typeof mount>) {
  await waitFor(
    () => h.scene.created > 0 || wrapper.find(".surface-notice").exists(),
  );
  await nextTick();
}

function statusTexts(wrapper: ReturnType<typeof mount>) {
  return {
    phase: wrapper.find(".t3d-status-phase dd").text(),
    blind: wrapper.find(".t3d-status-blind dd").text(),
    pot: wrapper.find(".t3d-status-pot dd").text(),
  };
}

function sendPoker(
  sock: { onmessage: ((event: { data: string }) => void) | null },
  patch: { phase?: string; pot?: number; handNumber?: number },
) {
  sock.onmessage?.({
    data: JSON.stringify({
      type: "poker:update",
      payload: {
        ...pokerUpdate,
        state: {
          ...pokerUpdate.state,
          ...patch,
        },
      },
    }),
  });
}

beforeEach(() => {
  setupBrowserMocks();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    {} as never,
  );
  h.scene.created = 0;
  h.scene.disposed = 0;
  fakeScene();
});

afterEach(() => {
  useWebSocket().disconnect();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("F1 状态条纯映射：五种 phase 中文文案与数字格式", () => {
  it("preflop/flop/turn/river/settled → 翻牌前/翻牌/转牌/河牌/结算", () => {
    expect(phaseLabel("preflop")).toBe("翻牌前");
    expect(phaseLabel("flop")).toBe("翻牌");
    expect(phaseLabel("turn")).toBe("转牌");
    expect(phaseLabel("river")).toBe("河牌");
    expect(phaseLabel("settled")).toBe("结算");
  });

  it("waiting/showdown 与未知/空值有友好兜底", () => {
    expect(phaseLabel("waiting")).toBe("等待开局");
    expect(phaseLabel("showdown")).toBe("摊牌");
    expect(phaseLabel("")).toBe("—");
    expect(phaseLabel("unknown-phase")).toBe("unknown-phase");
  });

  it("盲注与底池格式：等宽数字、非法值兜底", () => {
    expect(formatBlinds(1, 2)).toBe("1/2");
    expect(formatBlinds(5, 10)).toBe("5/10");
    expect(formatBlinds(0, 0)).toBe("—");
    expect(formatBlinds(Number.NaN, 2)).toBe("—");
    expect(formatPot(400)).toBe("400");
    expect(formatPot(8460)).toBe("8460");
    expect(formatPot(-5)).toBe("0");
    expect(formatPot(Number.POSITIVE_INFINITY)).toBe("0");
  });
});

describe("F1 状态条组件：无障碍语义与样式约束", () => {
  it("以 dl/dt/dd 输出阶段、盲注、底池，随 props 更新", async () => {
    const wrapper = mount(Table3DStatusBar, {
      props: { phase: "preflop", pot: 400, smallBlind: 1, bigBlind: 2 },
    });
    const dl = wrapper.find(".table-3d-status dl");
    expect(dl.exists()).toBe(true);
    expect(dl.attributes("aria-label")).toBe("牌局状态");
    expect(wrapper.findAll("dt").map((node) => node.text())).toEqual([
      "阶段",
      "盲注",
      "底池",
    ]);
    expect(statusTexts(wrapper)).toEqual({
      phase: "翻牌前",
      blind: "1/2",
      pot: "400",
    });

    await wrapper.setProps({ phase: "river", pot: 8460 });
    expect(statusTexts(wrapper)).toEqual({
      phase: "河牌",
      blind: "1/2",
      pot: "8460",
    });
    wrapper.unmount();
  });

  it("样式：等宽数字、不拦截画布事件、窄屏避开左上 HUD 三按钮", () => {
    const source = readFileSync(
      join(process.cwd(), "src/components/table/three/Table3DStatusBar.vue"),
      "utf8",
    );
    expect(source).toMatch(/font-variant-numeric:\s*tabular-nums/);
    expect(source).toMatch(/pointer-events:\s*none/);
    // 桌面端在右上（避开左上 HUD、右下聊天、底部 ActionBar）。
    expect(source).toMatch(/top:\s*12px;/);
    expect(source).toMatch(/right:\s*12px;/);
    // 窄屏（≤768px）下移到 HUD 按钮下方居中，不压住三按钮。
    const mobile = source.slice(source.indexOf("@media (max-width: 768px)"));
    expect(mobile).toMatch(/top:\s*56px;/);
    expect(mobile).toMatch(/left:\s*8px;/);
    expect(mobile).toMatch(/right:\s*8px;/);
  });
});

describe("F1 3D 模式状态条：仅 3D 渲染、与快照实时同步", () => {
  it("进入 3D 显示状态条并随 poker:update 更新，切回经典桌移除", async () => {
    const { wrapper, sock } = await openTableView(TableView, router);
    await waitFor3d(wrapper);
    expect(h.scene.created).toBe(1);
    expect(wrapper.find("[data-surface-mode='three']").exists()).toBe(true);
    const bar = wrapper.find(".table-3d-status");
    expect(bar.exists()).toBe(true);
    expect(bar.element.closest(".table-classic")).toBeNull();
    expect(statusTexts(wrapper)).toEqual({
      phase: "翻牌",
      blind: "1/2",
      pot: "400",
    });

    // 随真实 poker:update 快照更新（不在 3D 内自算或缓存）。
    sendPoker(sock, { phase: "turn", pot: 500 });
    await nextTick();
    expect(statusTexts(wrapper)).toEqual({
      phase: "转牌",
      blind: "1/2",
      pot: "500",
    });

    sendPoker(sock, { phase: "river", pot: 600 });
    await nextTick();
    expect(statusTexts(wrapper)).toEqual({
      phase: "河牌",
      blind: "1/2",
      pot: "600",
    });

    sendPoker(sock, { phase: "settled", pot: 700 });
    await nextTick();
    expect(statusTexts(wrapper)).toEqual({
      phase: "结算",
      blind: "1/2",
      pot: "700",
    });

    sendPoker(sock, { phase: "settled", pot: 8460 });
    await nextTick();
    expect(statusTexts(wrapper).pot).toBe("8460");

    // 经典模式底池被视觉隐藏（经典桌仍挂载），画面里只有 3D 状态条可见。
    expect(wrapper.find(".table-classic").classes()).toContain("is-hidden");
    expect(wrapper.findAll(".pot-display")).toHaveLength(1);

    sock.onmessage?.({
      data: JSON.stringify({
        type: "poker:hand_result",
        payload: {
          winners: [{ userId: "a", amount: 8460 }],
          handNames: { a: "一对" },
          reason: "showdown",
          showdownCards: {},
          displayMs: 60000,
        },
      }),
    });
    await nextTick();
    expect(wrapper.findAll(".hand-result-banner")).toHaveLength(1);
    expect(
      wrapper.get(".table-3d-status .hand-result-banner").text(),
    ).toContain("+8,460");

    // 切回经典桌：状态条卸载，经典桌底池恢复唯一。
    await wrapper.find(".hud-classic").trigger("click");
    await nextTick();
    expect(wrapper.find("[data-surface-mode='classic']").exists()).toBe(true);
    expect(wrapper.find(".table-3d-status").exists()).toBe(false);
    expect(wrapper.findAll(".hand-result-banner")).toHaveLength(1);
    await wrapper.get(".result-close").trigger("click");
    expect(wrapper.find(".hand-result-banner").exists()).toBe(false);
    expect(wrapper.find(".table-classic").classes()).not.toContain("is-hidden");
    expect(wrapper.findAll(".pot-display")).toHaveLength(1);
    wrapper.unmount();
  });
});

function sfcStyle(relativePath: string): string {
  const source = readFileSync(join(process.cwd(), relativePath), "utf8");
  const match = source.match(/<style[^>]*>([\s\S]*?)<\/style>/);
  return match ? match[1] : "";
}

function ruleColor(style: string, selector: string): string {
  const uncommented = style.replace(/\/\*[\s\S]*?\*\//g, "");
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = uncommented.match(
    new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`),
  );
  if (!match) return "";
  const color = match[1].match(/(?:^|;)\s*color:\s*([^;]+);/);
  return color ? color[1].trim() : "";
}

function hexLuminance(hex: string): number | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) return null;
  const channels = [0, 2, 4].map((offset) => {
    const value = parseInt(match[1].slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

/** 与固定深色 HUD 底色 #141826 的对比度（浅色主题不得拉低文字亮度）。 */
function contrastOnDarkHud(hex: string): number {
  const fg = hexLuminance(hex);
  const bg = hexLuminance("#141826");
  if (fg === null || bg === null) return 0;
  return (fg + 0.05) / (bg + 0.05);
}

describe("R1 浅色主题可读性：固定深色 HUD 不吃页面主题 token", () => {
  it("状态条值/标签/底池为固定亮色，不依赖 --text/--text-3，且对比度 >= 4.5", () => {
    const style = sfcStyle("src/components/table/three/Table3DStatusBar.vue");
    const value = ruleColor(style, ".t3d-status-value");
    const label = ruleColor(style, ".t3d-status-label");
    const pot = ruleColor(style, ".t3d-status-pot .t3d-status-value");

    // 浅色主题下 --text=#26292e / --text-3=#9a9da3：必须固定为亮色，不能 var(--text*)。
    expect(value.toLowerCase()).toBe("#f7f3ea");
    expect(label.toLowerCase()).toBe("#a9b4c9");
    expect(pot.toLowerCase()).toBe("#ffcf74");
    for (const color of [value, label, pot]) {
      expect(color).not.toMatch(/var\(/);
      expect(contrastOnDarkHud(color)).toBeGreaterThanOrEqual(4.5);
    }
    // 状态条整体不吃主题色 token（仅字号可复用非颜色 token）。
    expect(style).not.toMatch(/var\(--text/);
    expect(style).not.toMatch(/var\(--border/);
    expect(style).not.toMatch(/var\(--surface/);
  });

  it("其它 3D 固定深色浮层（Toolbar 提示 / 加载 / 降级提示）也用固定亮色", () => {
    const toolbar = sfcStyle("src/components/table/three/Table3DToolbar.vue");
    expect(ruleColor(toolbar, ".hud-hint").toLowerCase()).toBe("#a9b4c9");
    const scene = sfcStyle("src/components/table/three/Table3DScene.vue");
    expect(ruleColor(scene, ".table-3d-loading").toLowerCase()).toBe("#dfe4ee");
    const surface = sfcStyle("src/components/table/TableSurface.vue");
    expect(ruleColor(surface, ".surface-loading").toLowerCase()).toBe(
      "#dfe4ee",
    );
    expect(ruleColor(surface, ".surface-notice").toLowerCase()).toBe("#f7f3ea");
  });
});
