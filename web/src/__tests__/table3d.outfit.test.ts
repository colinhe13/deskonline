// @vitest-environment happy-dom
import { createPinia } from "pinia";
import { mount, flushPromises } from "@vue/test-utils";
import { expect, it, vi } from "vitest";
import { http } from "../utils/http";
import OutfitPreview from "../components/table/three/OutfitPreview.vue";
import type { Table3DSeat } from "../table3d/types";

vi.mock("../utils/http", () => ({ http: { get: vi.fn(), post: vi.fn() } }));

it("试穿只读，确认后购买一次，穿戴失败只重试新实例的穿戴", async () => {
  const hat = { id: "hat_cap", slot: "headwear", name: "棒球帽", price: 1200 };
  const item = {
    ...hat,
    itemId: hat.id,
    instanceId: "cap-2",
    status: "owned",
    equipped: false,
  };
  const before = { inventory: [], summary: { points: 5000 } };
  const after = { inventory: [item], summary: { points: 3800 } };
  vi.mocked(http.get)
    .mockResolvedValueOnce({ data: before })
    .mockResolvedValueOnce({ data: { items: [hat] } });
  const post = vi
    .mocked(http.post)
    .mockResolvedValueOnce({ data: after })
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({
      data: { ...after, inventory: [{ ...item, equipped: true }] },
    });
  const wrapper = mount(OutfitPreview, {
    props: { hero: { username: "小夏" } as Table3DSeat },
    global: { plugins: [createPinia()] },
  });
  await flushPromises();
  await wrapper.findAll(".options button")[1].trigger("click");
  await wrapper.get(".apply-outfit").trigger("click");
  expect(post).not.toHaveBeenCalled();
  expect(wrapper.text()).toContain("确认购买并穿戴");
  await wrapper.get(".apply-outfit").trigger("click");
  await flushPromises();
  expect(wrapper.text()).toContain("重试穿戴");
  await wrapper.get(".apply-outfit").trigger("click");
  await flushPromises();
  expect(post.mock.calls).toEqual([
    ["/api/economy/buy", { itemId: hat.id }],
    ...Array(2).fill([
      "/api/economy/equip",
      { instanceId: item.instanceId, equipped: true },
    ]),
  ]);
  expect(wrapper.get(".apply-outfit").text()).toBe("已穿戴");
  wrapper.unmount();
});
