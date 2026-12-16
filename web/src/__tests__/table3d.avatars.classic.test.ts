// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import router from "../router";
import { useWebSocket } from "../composables/useWebSocket";
import { openTableView, setupBrowserMocks } from "./table3d.fixtures";

vi.stubEnv("VITE_TABLE_3D", "1");

const { default: TableView } = await import("../views/TableView.vue");
const { TABLE_3D_ENABLED } = await import("../utils/featureFlags");

/**
 * B2 零请求隔离（flag open 但未切 3D）：
 * - 只停在经典桌时：GLB 请求数 = 0、3D 场景分包/GLB 均未请求、canvas = 0；
 * - 只有点击「3D 视角」后才会进入 3D 宿主。
 */
describe("B2 零请求隔离：flag on 但未切 3D 时 GLB 请求 = 0 且无 canvas", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    setupBrowserMocks();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as never,
    );
    fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response(null, { status: 404 }));
  });

  afterEach(() => {
    useWebSocket().disconnect();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("开关开、停留经典桌：有 3D 入口但 fetch 0 次、无 canvas", async () => {
    expect(TABLE_3D_ENABLED).toBe(true);
    const { wrapper } = await openTableView(TableView, router);
    expect(wrapper.find("[data-surface-mode='classic']").exists()).toBe(true);
    expect(wrapper.find(".surface-switch-btn").exists()).toBe(true);
    expect(wrapper.findAll("canvas")).toHaveLength(0);
    expect(wrapper.find(".table-3d").exists()).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    const requests = performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .filter((url) => /\.glb|table3d|avatars/.test(url));
    expect(requests).toEqual([]);
    wrapper.unmount();
  });
});
