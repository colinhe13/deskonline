import { defineStore } from "pinia";
import { ref } from "vue";

export interface AdviceDecisionPoint {
  phase: string;
  handNumber: number;
  actionLogLength: number;
  pot: number;
  toCall: number;
  generatedAt: number;
}

export interface AdvicePotOdds {
  toCall: number;
  requiredEquity: number;
}

export interface AdviceMetrics {
  madeHandName: string | null;
  equity: number | null;
  equityIterations: number;
  potOdds: AdvicePotOdds | null;
}

export interface AdviceGto {
  action: string;
  frequency: string;
  reason: string;
}

export interface AdviceExploit {
  opponent: string;
  note: string;
}

export interface AdviceRangeHolding {
  pattern: string;
  weight: number;
}

export interface AdviceOpponentRange {
  userId: string;
  username: string;
  seatIndex: number;
  rangeText: string;
  holdings: AdviceRangeHolding[];
}

export interface AdviceLlm {
  handStrength: string;
  gto: AdviceGto;
  exploits: AdviceExploit[];
  boardAnalysis: string;
  blockerNotes: string;
}

export interface AdviceResult {
  status: "full" | "metrics-only";
  metrics: AdviceMetrics;
  llm?: AdviceLlm;
  opponentRanges: AdviceOpponentRange[];
  decisionPoint: AdviceDecisionPoint;
}

export type AdviceRejectReason =
  "not-seated" | "no-hand" | "not-your-turn" | "in-flight";

const REJECT_MESSAGES: Record<AdviceRejectReason, string> = {
  "not-seated": "入座后才能使用 AI 建议",
  "no-hand": "当前没有进行中的手牌",
  "not-your-turn": "仅在你行动时才能生成新分析",
  "in-flight": "分析生成中，请稍候",
};

export const useAdviceStore = defineStore("advice", () => {
  const lastAdvice = ref<AdviceResult | null>(null);
  const loading = ref(false);
  const hint = ref<string | null>(null);
  const open = ref(false);

  function resetForNewHand() {
    lastAdvice.value = null;
    loading.value = false;
    hint.value = null;
  }

  function startRequest() {
    loading.value = true;
    hint.value = null;
  }

  function applyResult(advice: AdviceResult) {
    lastAdvice.value = advice;
    loading.value = false;
    hint.value = null;
  }

  function applyReject(reason: AdviceRejectReason) {
    loading.value = false;
    if (reason === "in-flight") return;
    hint.value = REJECT_MESSAGES[reason];
  }

  function openModal() {
    open.value = true;
  }

  function closeModal() {
    open.value = false;
  }

  return {
    lastAdvice,
    loading,
    hint,
    open,
    resetForNewHand,
    startRequest,
    applyResult,
    applyReject,
    openModal,
    closeModal,
  };
});
