// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import ActionBar from "../components/table/ActionBar.vue";
import type { PokerState } from "../stores/game";

interface ActionOption {
  type: string;
  amount?: number;
  min?: number;
  max?: number;
}

function pokerState(overrides: Record<string, unknown> = {}): PokerState {
  return {
    phase: "preflop",
    pot: 9,
    bigBlind: 2,
    smallBlind: 1,
    currentBet: 2,
    minRaise: 2,
    players: [{ userId: "me", username: "hero", chips: 200, bet: 0 }],
    ...overrides,
  } as unknown as PokerState;
}

const facingRaiseActions: ActionOption[] = [
  { type: "fold" },
  { type: "call", amount: 6 },
  { type: "raise", min: 8, max: 200 },
  { type: "allin", amount: 200 },
];

function panelButtons(wrapper: ReturnType<typeof mount>): string[] {
  return wrapper
    .findAll(".presets .btn-preset")
    .map((b) => b.text().replace(/\s+/g, " "));
}

async function openPanel(props: {
  actions: ActionOption[];
  pokerState: PokerState;
  myUserId: string;
}): Promise<ReturnType<typeof mount>> {
  const wrapper = mount(ActionBar, { props });
  await wrapper.get(".btn-size").trigger("click");
  return wrapper;
}

describe("ActionBar confirmation", () => {
  it("本轮最高、本人累计和实际跟注分开显示，提交仍使用服务端选项", async () => {
    const wrapper = mount(ActionBar, {
      props: {
        myUserId: "me",
        actions: [{ type: "fold" }, { type: "call", amount: 5000 }],
        pokerState: pokerState({
          currentBet: 8000,
          players: [{ userId: "me", chips: 20000, bet: 3000 }],
        }),
      },
    });
    expect(wrapper.get(".bet-summary").text()).toContain("本轮最高 8,000");
    expect(wrapper.get(".bet-summary").text()).toContain("已投 3,000");
    expect(wrapper.get(".btn-call").text()).toContain("5,000");
    await wrapper.get(".btn-call").trigger("click");
    expect(wrapper.emitted("action")?.[0]).toEqual(["call", 5000]);
    wrapper.unmount();
  });

  it("短筹码全下需要独立确认，双击入口和 Esc 返回都不会下注", async () => {
    const wrapper = mount(ActionBar, {
      props: {
        actions: [{ type: "fold" }, { type: "allin", amount: 3 }],
        pokerState: pokerState({
          players: [{ userId: "me", chips: 3, bet: 0 }],
        }),
        myUserId: "me",
      },
    });
    const tap = { detail: 1, clientX: 201, clientY: 560 };
    await wrapper.get(".btn-size").trigger("click", tap);
    await wrapper.get(".btn-allin").trigger("click", { ...tap, detail: 2 });
    await wrapper.get(".back-action").trigger("keydown", { key: "Escape" });
    expect(wrapper.emitted("action")).toBeUndefined();
    await wrapper.get(".btn-size").trigger("click");
    await wrapper.get(".btn-allin").trigger("click");
    expect(wrapper.emitted("action")).toEqual([["allin", 3]]);
    wrapper.unmount();
  });
});
describe("ActionBar preflop sizing tiers", () => {
  it("shows multiplier tiers when facing a preflop raise", async () => {
    const wrapper = await openPanel({
      actions: facingRaiseActions,
      pokerState: pokerState({ currentBet: 6, minRaise: 4 }),
      myUserId: "me",
    });
    const buttons = panelButtons(wrapper);
    // Facing a 3BB open: 2.5x/3x/4x of the current bet.
    expect(buttons.some((t) => t.startsWith("2.5倍 (15)"))).toBe(true);
    expect(buttons.some((t) => t.startsWith("3倍 (18)"))).toBe(true);
    expect(buttons.some((t) => t.startsWith("4倍 (24)"))).toBe(true);
    // Absolute BB targets are replaced (they would be illegal min-wise).
    expect(buttons.some((t) => t.includes("2.5BB"))).toBe(false);
    expect(buttons.some((t) => t.includes("3BB"))).toBe(false);
    expect(buttons.some((t) => t.includes("4BB"))).toBe(false);
  });

  it("keeps the absolute BB tiers when the pot is unopened", async () => {
    const wrapper = await openPanel({
      actions: [
        { type: "fold" },
        { type: "check" },
        { type: "raise", min: 2, max: 200 },
        { type: "allin", amount: 200 },
      ],
      pokerState: pokerState({ currentBet: 2, minRaise: 2 }),
      myUserId: "me",
    });
    const buttons = panelButtons(wrapper);
    expect(buttons.some((t) => t.startsWith("2.5BB (5)"))).toBe(true);
    expect(buttons.some((t) => t.startsWith("3BB (6)"))).toBe(true);
    expect(buttons.some((t) => t.startsWith("4BB (8)"))).toBe(true);
    expect(buttons.some((t) => t.includes("2.5倍"))).toBe(false);
  });

  it("emits the multiplier commit on confirm", async () => {
    const wrapper = await openPanel({
      actions: facingRaiseActions,
      pokerState: pokerState({ currentBet: 6, minRaise: 4 }),
      myUserId: "me",
    });
    const mult = wrapper
      .findAll(".presets .btn-preset")
      .find((b) => b.text().startsWith("2.5倍"));
    expect(mult).toBeTruthy();
    await mult!.trigger("click");
    const confirm = wrapper.find(".raise-control .btn-raise");
    await confirm.trigger("click");
    const emitted = wrapper.emitted("action");
    expect(emitted?.at(-1)).toEqual(["raise", 15]);
  });
});

describe("ActionBar postflop overbet tier", () => {
  it("offers the 1.5x pot button when legal and affordable", async () => {
    const wrapper = await openPanel({
      actions: [
        { type: "fold" },
        { type: "check" },
        { type: "raise", min: 2, max: 300 },
        { type: "allin", amount: 300 },
      ],
      pokerState: pokerState({
        phase: "flop",
        pot: 100,
        currentBet: 0,
        minRaise: 2,
        players: [{ userId: "me", username: "hero", chips: 300, bet: 0 }],
      }),
      myUserId: "me",
    });
    const buttons = panelButtons(wrapper);
    expect(buttons.some((t) => t.startsWith("1.5倍池 (150)"))).toBe(true);
  });

  it("hides the 1.5x pot button when the stack cannot afford it", async () => {
    const wrapper = await openPanel({
      actions: [
        { type: "fold" },
        { type: "check" },
        { type: "raise", min: 2, max: 100 },
        { type: "allin", amount: 100 },
      ],
      pokerState: pokerState({
        phase: "flop",
        pot: 100,
        currentBet: 0,
        minRaise: 2,
        players: [{ userId: "me", username: "hero", chips: 100, bet: 0 }],
      }),
      myUserId: "me",
    });
    const buttons = panelButtons(wrapper);
    expect(buttons.some((t) => t.includes("1.5倍池"))).toBe(false);
    expect(buttons.some((t) => t.startsWith("满池 (100)"))).toBe(true);
  });
});
