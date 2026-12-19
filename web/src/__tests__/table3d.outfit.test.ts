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
  await wrapper.findAll(".tabs button")[1].trigger("click");
  await wrapper.get('[aria-label="选择装扮部位"] button').trigger("click");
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

it("只在确认保存后同步基础形象，试穿物品不随形象提交", async () => {
  vi.clearAllMocks();
  const avatar = {
    gender: "female",
    shirt: "stone",
    hair: "buns",
    face: "oval",
  };
  vi.mocked(http.get)
    .mockResolvedValueOnce({ data: { summary: { points: 1000, avatar } } })
    .mockResolvedValueOnce({ data: { items: [] } });
  const post = vi.mocked(http.post).mockResolvedValueOnce({
    data: { avatar: { ...avatar, hair: "curls", shirt: "sky" } },
  });
  const wrapper = mount(OutfitPreview, {
    props: { hero: { username: "新玩家" } as Table3DSeat },
    global: { plugins: [createPinia()] },
  });
  await flushPromises();
  expect(
    wrapper.findAll(".trait button[aria-pressed=true]").map((b) => b.text()),
  ).toEqual(["女", "三", "二", "✓"]);
  await wrapper.get('[aria-label="海蓝"]').trigger("click");
  await wrapper.findAll('[aria-label="发型"] button')[1].trigger("click");
  expect(post).not.toHaveBeenCalled();
  expect(wrapper.emitted("change")?.at(-1)?.[0]).toMatchObject({
    avatar: { ...avatar, hair: "curls", shirt: "sky" },
  });
  await wrapper.get(".apply-outfit").trigger("click");
  await flushPromises();
  expect(post.mock.calls).toEqual([
    ["/api/economy/avatar", { ...avatar, hair: "curls", shirt: "sky" }],
  ]);
  expect(wrapper.text()).toContain("形象已保存");
  wrapper.unmount();
});
