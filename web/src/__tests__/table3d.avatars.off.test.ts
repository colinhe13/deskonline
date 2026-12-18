// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import router from "../router";
import { useWebSocket } from "../composables/useWebSocket";
vi.hoisted(() => vi.stubEnv("VITE_TABLE_3D", "0"));
import { TABLE_3D_ENABLED } from "../utils/featureFlags";
import { openTableView, setupBrowserMocks } from "./table3d.fixtures";

const { default: TableView } = await import("../views/TableView.vue");

/**
 * B2 零请求隔离（显式关闭开关）：
 * - GLB 请求数 = 0（用 fetch 调用计数断言，不只看 DOM）；
 * - 无 canvas、无 3D 入口，经典桌照常可用。
 */
describe("B2 零请求隔离：flag off 时 GLB 请求 = 0 且无 canvas", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    setupBrowserMocks();
    fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response(null, { status: 404 }));
  });

  afterEach(() => {
    useWebSocket().disconnect();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("默认构建开关关闭：挂载牌桌后 fetch 0 次、GLB 请求 0、canvas 0", async () => {
    expect(TABLE_3D_ENABLED).toBe(false);
    const { wrapper } = await openTableView(TableView, router);
    expect(wrapper.find("[data-surface-mode='classic']").exists()).toBe(true);
    expect(wrapper.findAll("canvas")).toHaveLength(0);
    expect(wrapper.find(".table-3d").exists()).toBe(false);
    expect(wrapper.find(".surface-switch-btn").exists()).toBe(false);
    expect(wrapper.findAll(".seat-position")).toHaveLength(4);

    const calls = fetchSpy.mock.calls.map((args: unknown[]) => {
      const input = args[0] as RequestInfo | URL;
      return typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    });
    expect(
      calls.filter((url: string) => /\.glb|table3d|avatars/.test(url)),
    ).toEqual([]);
    expect(calls).toHaveLength(0);
    // 单轮快照后再确认一次（快照更新也不会触发 GLB 请求）
    wrapper.unmount();
  });
});
