// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import AiPickerModal from "../components/table/AiPickerModal.vue";
import type { AiAccountOption } from "../stores/game";

const options: AiAccountOption[] = [
  {
    username: "AI_XiaoZhi",
    difficultyStars: 3,
    available: true,
  },
  {
    username: "AI_LaoWang",
    difficultyStars: 2,
    available: false,
  },
  {
    username: "AI_XiaoMei",
    difficultyStars: 1,
    available: true,
  },
  {
    username: "AI_AQiang",
    difficultyStars: 4,
    available: true,
  },
];

describe("AiPickerModal", () => {
  it("renders active choices and marks occupied accounts", () => {
    const wrapper = mount(AiPickerModal, { props: { options } });

    expect(wrapper.findAll(".ai-option")).toHaveLength(4);
    expect(wrapper.text()).toContain("AI_XiaoZhi");
    expect(wrapper.text()).toContain("已在本桌");
    expect(wrapper.findAll(".ai-option")[1].attributes("disabled")).toBe("");

    // 仅用星星数量表达难度（3★/2★/1★/4★），不出现类型描述文案。
    expect(wrapper.findAll(".option-stars").map((node) => node.text())).toEqual(
      ["★★★", "★★", "★", "★★★★"],
    );
    expect(wrapper.text()).not.toContain("紧凶");
    expect(wrapper.text()).not.toContain("TAG");
    expect(wrapper.text()).not.toContain("松凶");
    expect(wrapper.text()).not.toContain("LAG");
    expect(wrapper.text()).not.toContain("疯狂");
    expect(wrapper.text()).not.toContain("均衡");
  });

  it("shows no asset threshold and keeps every unseated AI selectable", () => {
    const mixed: AiAccountOption[] = [
      {
        username: "AI_XiaoMei",
        difficultyStars: 1,
        available: true,
      },
      {
        username: "AI_AQiang",
        difficultyStars: 4,
        available: false,
      },
    ];
    const wrapper = mount(AiPickerModal, { props: { options: mixed } });
    const buttons = wrapper.findAll(".ai-option");

    expect(buttons[0].attributes("disabled")).toBeUndefined();
    expect(buttons[0].text()).toContain("可添加");
    expect(buttons[0].text()).toContain("★");
    expect(buttons[0].text()).not.toContain("门槛");
    expect(buttons[1].attributes("disabled")).toBe("");
    expect(buttons[1].text()).toContain("已在本桌");
    expect(buttons[1].text()).toContain("★★★★");
    expect(wrapper.text()).not.toContain("总资产");
    expect(wrapper.text()).not.toContain("MANIAC");
    expect(wrapper.text()).not.toContain("BALANCED");
  });

  it("emits the selected account name and close event", async () => {
    const wrapper = mount(AiPickerModal, { props: { options } });

    await wrapper.findAll(".ai-option")[0].trigger("click");
    await wrapper.find(".modal-overlay").trigger("click");

    expect(wrapper.emitted("select")).toEqual([["AI_XiaoZhi"]]);
    expect(wrapper.emitted("close")).toHaveLength(1);
  });
});
