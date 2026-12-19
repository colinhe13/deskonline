// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import ActionBar from "../components/table/ActionBar.vue";
import PlayerSeat from "../components/table/PlayerSeat.vue";
import ChatPanel from "../components/chat/ChatPanel.vue";
import { createPinia, setActivePinia } from "pinia";
import { deriveTableSfx } from "../utils/tableSfx";
import type { TableSfxMeta } from "../utils/tableSfx";
import type { HandResultInfo, PokerState } from "../stores/game";
import {
  isSfxEnabled,
  playSfx,
  resetSfxForTests,
  setSfxEnabled,
  toggleSfxEnabled,
} from "../utils/sfx";

function player(overrides: Record<string, unknown> = {}) {
  return {
    userId: "a",
    username: "Alice",
    seatIndex: 0,
    chips: 1000,
    bet: 0,
    totalBet: 0,
    folded: false,
    allIn: false,
    cards: [],
    isDealer: false,
    isSmallBlind: false,
    isBigBlind: false,
    ...overrides,
  };
}

function state(overrides: Record<string, unknown> = {}): PokerState {
  return {
    phase: "preflop",
    communityCards: [],
    pot: 3,
    players: [player(), player({ userId: "b", username: "Bob", seatIndex: 1 })],
    currentPlayerIndex: 0,
    dealerIndex: 0,
    smallBlind: 1,
    bigBlind: 2,
    currentBet: 2,
    minRaise: 2,
    handNumber: 1,
    ...overrides,
  } as unknown as PokerState;
}

function meta(overrides: Partial<TableSfxMeta> = {}): TableSfxMeta {
  return { myTurn: false, result: null, myUserId: "a", ...overrides };
}

const result = (overrides: Partial<HandResultInfo> = {}): HandResultInfo => ({
  winners: [{ userId: "a", amount: 20 }],
  showdownCards: {},
  handNames: {},
  reason: "fold",
  ...overrides,
});

describe("deriveTableSfx 音效推导", () => {
  it("初始快照不补播音效", () => {
    expect(deriveTableSfx(null, state(), meta(), meta())).toEqual([]);
  });

  it("新一手开牌播 deal，转入自己行动时再附加 turn", () => {
    const prev = state({ phase: "settled", handNumber: 1 });
    const next = state({ phase: "preflop", handNumber: 2 });
    expect(deriveTableSfx(prev, next, meta(), meta())).toEqual(["deal"]);
    expect(
      deriveTableSfx(
        prev,
        next,
        meta({ myTurn: false }),
        meta({ myTurn: true }),
      ),
    ).toEqual(["deal", "turn"]);
  });

  it("结算结果优先且只播一次：自己赢 win，否则 end", () => {
    const r = result();
    expect(
      deriveTableSfx(state(), state(), meta(), meta({ result: r })),
    ).toEqual(["win"]);
    const lost = result({ winners: [{ userId: "b", amount: 20 }] });
    expect(
      deriveTableSfx(state(), state(), meta(), meta({ result: lost })),
    ).toEqual(["end"]);
    // 同一 result 引用不会重复触发
    expect(
      deriveTableSfx(
        state(),
        state(),
        meta({ result: r }),
        meta({ result: r }),
      ),
    ).toEqual([]);
  });

  it("下注增长播 chips，全下播 allin", () => {
    const prev = state();
    const raised = state({
      pot: 13,
      players: [player({ bet: 10 }), player({ userId: "b" })],
      currentBet: 10,
    });
    expect(deriveTableSfx(prev, raised, meta(), meta())).toEqual(["chips"]);

    const allin = state({
      pot: 13,
      players: [
        player({ bet: 10, allIn: true, chips: 0 }),
        player({ userId: "b" }),
      ],
      currentBet: 10,
    });
    expect(deriveTableSfx(prev, allin, meta(), meta())).toEqual(["allin"]);
  });

  it("弃牌与公共牌增加分别播 fold / flip", () => {
    const prev = state();
    const folded = state({
      players: [player(), player({ userId: "b", folded: true })],
    });
    expect(deriveTableSfx(prev, folded, meta(), meta())).toEqual(["fold"]);

    const flop = state({
      phase: "flop",
      communityCards: [
        { rank: "A", suit: "spades" },
        { rank: "K", suit: "hearts" },
        { rank: "2", suit: "clubs" },
      ],
    });
    expect(deriveTableSfx(prev, flop, meta(), meta())).toEqual(["flip"]);
  });

  it("同一街内无下注变化的行动者切换视为过牌 knock", () => {
    const prev = state({ phase: "flop", currentPlayerIndex: 0, pot: 10 });
    const next = state({ phase: "flop", currentPlayerIndex: 1, pot: 10 });
    expect(deriveTableSfx(prev, next, meta(), meta())).toEqual(["knock"]);
    expect(
      deriveTableSfx(
        prev,
        next,
        meta({ myTurn: false }),
        meta({ myTurn: true }),
      ),
    ).toEqual(["knock", "turn"]);
  });

  it("轮到自己行动时单独补 turn", () => {
    expect(
      deriveTableSfx(
        state({ phase: "flop", pot: 10 }),
        state({ phase: "flop", pot: 10 }),
        meta({ myTurn: false }),
        meta({ myTurn: true }),
      ),
    ).toEqual(["turn"]);
  });
});

function makeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    clear: () => map.clear(),
    key: (index: number) => [...map.keys()][index] ?? null,
    get length() {
      return map.size;
    },
  } as Storage;
}

describe("牌桌音效偏好", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", makeStorage());
    resetSfxForTests();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("默认开启，可持久化关闭与切换", () => {
    expect(isSfxEnabled()).toBe(true);
    setSfxEnabled(false);
    expect(isSfxEnabled()).toBe(false);
    expect(localStorage.getItem("deskonline:sfx-enabled")).toBe("0");

    resetSfxForTests();
    expect(isSfxEnabled()).toBe(false);
    expect(toggleSfxEnabled()).toBe(true);
    expect(localStorage.getItem("deskonline:sfx-enabled")).toBe("1");
  });

  it("无 AudioContext 环境下播放音效不抛错", () => {
    expect(() => playSfx("chips")).not.toThrow();
  });
});

const baseActions = [
  { type: "fold" },
  { type: "check" },
  { type: "raise", min: 2, max: 200 },
  { type: "allin", amount: 200 },
];

function mountPostflopActionBar(actions = baseActions) {
  return mount(ActionBar, {
    props: {
      actions,
      pokerState: state({
        phase: "flop",
        pot: 100,
        currentBet: 0,
        minRaise: 2,
        players: [player({ bet: 10, chips: 190 })],
      }),
      myUserId: "a",
    },
  });
}

describe("ActionBar 下注操作体验", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("显示本次投入与目标总额，并按局面使用下注/加注措辞", async () => {
    const wrapper = mountPostflopActionBar();
    await wrapper.get(".btn-size").trigger("click");
    const confirm = wrapper.get(".raise-control .btn-raise");
    expect(confirm.attributes("aria-label")).toContain("下注 2");
    await wrapper.findAll(".presets .btn-preset")[1].trigger("click");
    expect(wrapper.emitted("action")).toBeUndefined();
    expect(confirm.attributes("aria-label")).toContain("本次投入 40");
    await wrapper.setProps({
      pokerState: { ...wrapper.props("pokerState")!, currentBet: 20 },
    });
    await wrapper.get('input[type="number"]').setValue("40");
    expect(confirm.attributes("aria-label")).toBe("加注到 50，本次投入 40");
    await confirm.trigger("click");
    expect(wrapper.emitted("action")).toEqual([["raise", 40]]);
    wrapper.unmount();
  });

  it("无效金额禁止提交，快捷全下仍需明确确认", async () => {
    const wrapper = mountPostflopActionBar();
    await wrapper.get(".btn-size").trigger("click");
    const confirm = wrapper.get(".raise-control .btn-raise");
    await wrapper.get('input[type="number"]').setValue("1");
    expect(confirm.attributes("disabled")).toBeDefined();
    expect(wrapper.get('[role="alert"]').text()).toContain("2–200");
    await wrapper.get(".presets .btn-preset:last-child").trigger("click");
    expect(confirm.attributes("aria-label")).toContain("全下 190");
    expect(wrapper.emitted("action")).toBeUndefined();
    await confirm.trigger("click");
    expect(wrapper.emitted("action")).toEqual([["allin", 190]]);
    wrapper.unmount();
  });

  it("提交一次后禁用所有操作，防止连点重复发送", async () => {
    const wrapper = mountPostflopActionBar();
    await wrapper.get(".btn-size").trigger("click");
    const confirm = wrapper.find(".raise-control .btn-raise");
    await confirm.trigger("click");
    await confirm.trigger("click");

    expect(wrapper.emitted("action")).toHaveLength(1);
    expect(wrapper.emitted("action")?.[0]).toEqual(["raise", 2]);
    expect((confirm.element as HTMLButtonElement).disabled).toBe(true);
    expect(
      wrapper
        .findAll(".raise-panel .action-btn")
        .every((b) => (b.element as HTMLButtonElement).disabled),
    ).toBe(true);

    // 服务器新快照（actions 替换）后解除锁定
    await wrapper.setProps({ actions: [...baseActions] });
    await nextTick();
    expect(wrapper.find(".raise-panel").exists()).toBe(false);
    expect(wrapper.get(".btn-size").attributes("disabled")).toBeUndefined();
    await wrapper.get(".btn-size").trigger("click");
    expect(wrapper.get(".btn-raise").attributes("disabled")).toBeUndefined();
    wrapper.unmount();
  });

  it("超时后自动解除提交锁定", async () => {
    vi.useFakeTimers();
    const wrapper = mountPostflopActionBar();
    await wrapper.get(".btn-size").trigger("click");
    const confirm = wrapper.find(".raise-control .btn-raise");
    await confirm.trigger("click");
    expect((confirm.element as HTMLButtonElement).disabled).toBe(true);
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect((confirm.element as HTMLButtonElement).disabled).toBe(false);
    wrapper.unmount();
  });
});

function seat(overrides: Record<string, unknown> = {}) {
  return {
    index: 0,
    userId: "a",
    username: "Alice",
    chips: 1000,
    buyIn: 1000,
    connected: true,
    autoManaged: false,
    confirmed: true,
    bet: 0,
    folded: false,
    allIn: false,
    isDealer: false,
    cards: [],
    ...overrides,
  };
}

describe("PlayerSeat 状态呈现", () => {
  it("显示小盲/大盲徽标", () => {
    const sb = mount(PlayerSeat, {
      props: {
        seat: seat({ isSmallBlind: true }),
        isHost: false,
        isMe: false,
        isCurrent: false,
        isWinner: false,
      },
    });
    expect(sb.find(".blind-badge.sb").text()).toBe("小盲");
    expect(sb.find(".blind-badge").attributes("title")).toBe("小盲注");

    const bb = mount(PlayerSeat, {
      props: {
        seat: seat({ isBigBlind: true }),
        isHost: false,
        isMe: false,
        isCurrent: false,
        isWinner: false,
      },
    });
    expect(bb.find(".blind-badge.bb").text()).toBe("大盲");
    expect(bb.find(".blind-badge").attributes("title")).toBe("大盲注");
  });

  it("当前行动者区分轮到你与思考中，非行动者不显示", () => {
    const me = mount(PlayerSeat, {
      props: {
        seat: seat(),
        isHost: false,
        isMe: true,
        isCurrent: true,
        isWinner: false,
      },
    });
    expect(me.find(".thinking-note").text()).toBe("轮到你");

    const other = mount(PlayerSeat, {
      props: {
        seat: seat(),
        isHost: false,
        isMe: false,
        isCurrent: true,
        isWinner: false,
      },
    });
    expect(other.find(".thinking-note").text()).toBe("思考中");

    const idle = mount(PlayerSeat, {
      props: {
        seat: seat({ folded: true }),
        isHost: false,
        isMe: false,
        isCurrent: false,
        isWinner: false,
      },
    });
    expect(idle.find(".thinking-note").exists()).toBe(false);
    expect(idle.find(".fold-badge").exists()).toBe(true);
  });

  it("可选择的空位有可点击提示，不可选时不显示 +", () => {
    const empty = seat({
      userId: null,
      username: null,
      chips: 0,
      confirmed: false,
    });
    const selectable = mount(PlayerSeat, {
      props: {
        seat: empty,
        isHost: true,
        isMe: false,
        isCurrent: false,
        isWinner: false,
        selectable: true,
      },
    });
    expect(selectable.classes()).toContain("can-select");
    expect(selectable.find(".empty-seat").text()).toBe("空位 +");
    expect(selectable.find(".empty-seat").attributes("title")).toBe(
      "点击选择这个座位",
    );

    const locked = mount(PlayerSeat, {
      props: {
        seat: empty,
        isHost: false,
        isMe: false,
        isCurrent: false,
        isWinner: false,
        selectable: false,
      },
    });
    expect(locked.classes()).not.toContain("can-select");
    expect(locked.find(".empty-seat").text()).toBe("空位");
    expect(locked.find(".empty-seat").attributes("title")).toBeUndefined();
  });
});

describe("ChatPanel 展开后聚焦输入框", () => {
  it("defineExpose 的 focusInput 调用输入框 focus", () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const wrapper = mount(ChatPanel, {
      props: { myUserId: "a" },
      global: { plugins: [pinia] },
    });
    const input = wrapper.find(".chat-input").element as HTMLInputElement;
    const spy = vi.spyOn(input, "focus");
    (wrapper.vm as unknown as { focusInput: () => void }).focusInput();
    expect(spy).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });
});
