// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import AiPickerModal from "../components/table/AiPickerModal.vue";

describe("AiPickerModal", () => {
  it("offers only counts and emits on a single click", async () => {
    const wrapper = mount(AiPickerModal, { props: { maxCount: 4 } });
    expect(
      wrapper.findAll(".ai-option").map((button) => button.text()),
    ).toEqual(["1 人", "2 人", "3 人", "4 人"]);
    await wrapper.findAll(".ai-option")[1].trigger("click");
    expect(wrapper.emitted("select")).toEqual([[2]]);
  });
  it("updates when availability changes and allows cancellation", async () => {
    const wrapper = mount(AiPickerModal, { props: { maxCount: 2 } });
    await wrapper.setProps({ maxCount: 0 });
    expect(wrapper.findAll(".ai-option")).toHaveLength(0);
    await wrapper.find(".btn-ghost").trigger("click");
    expect(wrapper.emitted("close")).toHaveLength(1);
    expect(wrapper.emitted("select")).toBeUndefined();
  });
});
