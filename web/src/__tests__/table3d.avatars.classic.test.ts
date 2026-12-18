// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import router from "../router";
import { useWebSocket } from "../composables/useWebSocket";
import { openTableView, setupBrowserMocks } from "./table3d.fixtures";

vi.stubEnv("VITE_TABLE_3D", "1");

const { default: TableView } = await import("../views/TableView.vue");
const { TABLE_3D_ENABLED } = await import("../utils/featureFlags");

describe("默认 3D 在无 WebGL 设备上回退，避免下载模型", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    setupBrowserMocks();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response(null, { status: 404 }));
  });

  afterEach(() => {
    useWebSocket().disconnect();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("自动回退经典桌，不发模型请求且不重复建画布", async () => {
    expect(TABLE_3D_ENABLED).toBe(true);
    const { wrapper } = await openTableView(TableView, router);
    await vi.waitFor(() =>
      expect(wrapper.find(".surface-notice").exists()).toBe(true),
    );
    expect(wrapper.find("[data-surface-mode='classic']").exists()).toBe(true);
    expect(
      wrapper.get(".surface-switch-btn").attributes("disabled"),
    ).toBeDefined();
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
