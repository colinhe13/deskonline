// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import AdviceModal from "../components/table/AdviceModal.vue";
import type { AdviceResult } from "../stores/advice";

const baseDecisionPoint = {
  phase: "flop",
  handNumber: 7,
  actionLogLength: 9,
  pot: 120,
  toCall: 20,
  generatedAt: Date.UTC(2026, 7, 6, 12, 0, 0),
};

const fullAdvice: AdviceResult = {
  status: "full",
  metrics: {
    madeHandName: "一对 A",
    equity: 0.623,
    equityIterations: 500,
    potOdds: { toCall: 20, requiredEquity: 0.143 },
  },
  llm: {
    handStrength: "顶对顶踢脚，牌面干燥，属于强成牌。",
    gto: {
      action: "raise",
      frequency: "70% 加注 / 30% 过牌",
      reason: "价值加注",
    },
    exploits: [
      { opponent: "AI_XiaoZhi", note: "面对持续下注弃牌率高，可施压。" },
    ],
    boardAnalysis: "K-8-3 彩虹面，范围优势在翻前加注方。",
    blockerNotes: "手持 A 阻挡对手部分顶对组合。",
  },
  opponentRanges: [
    {
      userId: "u2",
      username: "AI_XiaoZhi",
      seatIndex: 2,
      rangeText: "中等对子与 Kx",
      holdings: [
        { pattern: "88", weight: 1 },
        { pattern: "AKs", weight: 2 },
      ],
    },
  ],
  decisionPoint: baseDecisionPoint,
};

const metricsOnlyAdvice: AdviceResult = {
  status: "metrics-only",
  metrics: {
    madeHandName: null,
    equity: null,
    equityIterations: 0,
    potOdds: null,
  },
  opponentRanges: [],
  decisionPoint: baseDecisionPoint,
};

function mountModal(props: {
  advice: AdviceResult | null;
  loading: boolean;
  isMyTurn: boolean;
  hint: string | null;
}) {
  return mount(AdviceModal, { props });
}

describe("AdviceModal", () => {
  it("shows the loading state", () => {
    const wrapper = mountModal({
      advice: null,
      loading: true,
      isMyTurn: true,
      hint: null,
    });
    expect(wrapper.text()).toContain("AI 正在分析当前牌局");
    expect(wrapper.find(".btn-refresh").attributes("disabled")).toBe("");
  });

  it("renders full advice with metrics, sections and ranges", () => {
    const wrapper = mountModal({
      advice: fullAdvice,
      loading: false,
      isMyTurn: true,
      hint: null,
    });
    expect(wrapper.text()).toContain("一对 A");
    expect(wrapper.text()).toContain("62.3%");
    expect(wrapper.text()).toContain("14.3%");
    expect(wrapper.text()).toContain("下注 / 加注");
    expect(wrapper.text()).toContain("70% 加注 / 30% 过牌");
    expect(wrapper.text()).toContain("AI_XiaoZhi");
    expect(wrapper.text()).toContain("面对持续下注弃牌率高");
    expect(wrapper.text()).toContain("88、AKs");
    expect(wrapper.text()).toContain("AI 分析，仅供娱乐参考");
    expect(wrapper.find(".stale-note").exists()).toBe(false);
  });

  it("shows the degraded note for metrics-only advice", () => {
    const wrapper = mountModal({
      advice: metricsOnlyAdvice,
      loading: false,
      isMyTurn: true,
      hint: null,
    });
    expect(wrapper.text()).toContain("策略分析暂不可用");
    expect(wrapper.text()).not.toContain("GTO 基准建议");
  });

  it("shows the empty-state guidance without advice", () => {
    const wrapper = mountModal({
      advice: null,
      loading: false,
      isMyTurn: false,
      hint: null,
    });
    expect(wrapper.text()).toContain("仅在你行动时才能生成分析");
  });

  it("shows a server reject hint when provided", () => {
    const wrapper = mountModal({
      advice: null,
      loading: false,
      isMyTurn: false,
      hint: "仅在你行动时才能生成新分析",
    });
    expect(wrapper.text()).toContain("仅在你行动时才能生成新分析");
  });

  it("marks cached advice as stale when it is not my turn", () => {
    const wrapper = mountModal({
      advice: fullAdvice,
      loading: false,
      isMyTurn: false,
      hint: null,
    });
    expect(wrapper.text()).toContain("本建议生成于翻牌阶段");
    expect(wrapper.find(".btn-refresh").exists()).toBe(false);
  });

  it("emits refresh and close", async () => {
    const wrapper = mountModal({
      advice: fullAdvice,
      loading: false,
      isMyTurn: true,
      hint: null,
    });
    await wrapper.find(".btn-refresh").trigger("click");
    await wrapper.find(".btn-close").trigger("click");
    await wrapper.find(".advice-overlay").trigger("click");
    expect(wrapper.emitted("refresh")).toHaveLength(1);
    expect(wrapper.emitted("close")).toHaveLength(2);
  });
});
