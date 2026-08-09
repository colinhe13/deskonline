<template>
  <div class="advice-overlay" @click.self="$emit('close')">
    <div class="advice-panel">
      <header class="advice-header">
        <h2>AI 建议</h2>
        <div class="advice-header-actions">
          <button
            v-if="isMyTurn"
            type="button"
            class="btn-refresh"
            :disabled="loading"
            @click="$emit('refresh')"
          >
            {{ loading ? "分析中…" : "重新分析" }}
          </button>
          <button type="button" class="btn-close" @click="$emit('close')">
            关闭
          </button>
        </div>
      </header>

      <div class="advice-body">
        <div v-if="loading" class="state-block">AI 正在分析当前牌局…</div>

        <template v-else-if="advice">
          <p v-if="!isMyTurn" class="stale-note">
            本建议生成于{{ phaseLabel(advice.decisionPoint.phase) }}阶段（{{
              generatedTime
            }}），牌局可能已推进，仅作为上一决策点的参考。
          </p>

          <section class="metrics-grid">
            <div class="metric-cell">
              <span class="metric-value">{{
                advice.metrics.madeHandName ?? "—"
              }}</span>
              <span class="metric-label">当前成牌</span>
            </div>
            <div class="metric-cell">
              <span class="metric-value">{{ equityText }}</span>
              <span class="metric-label">胜率 Equity</span>
            </div>
            <div class="metric-cell">
              <span class="metric-value">{{ callText }}</span>
              <span class="metric-label">需跟注</span>
            </div>
            <div class="metric-cell">
              <span class="metric-value">{{ requiredEquityText }}</span>
              <span class="metric-label">所需胜率（底池赔率）</span>
            </div>
          </section>

          <p v-if="advice.status === 'metrics-only'" class="degraded-note">
            策略分析暂不可用（AI 服务异常或超时），仅展示关键数字。
          </p>

          <template v-else-if="advice.llm">
            <section class="advice-section">
              <h3>手牌强度</h3>
              <p>{{ advice.llm.handStrength }}</p>
            </section>

            <section class="advice-section">
              <h3>GTO 基准建议</h3>
              <p class="gto-action">
                {{ actionLabel(advice.llm.gto.action) }}
                <span class="gto-frequency">{{
                  advice.llm.gto.frequency
                }}</span>
              </p>
              <p>{{ advice.llm.gto.reason }}</p>
            </section>

            <section
              v-if="advice.llm.exploits.length > 0"
              class="advice-section"
            >
              <h3>剥削性建议</h3>
              <ul>
                <li v-for="(e, i) in advice.llm.exploits" :key="i">
                  <span class="exploit-target">{{ e.opponent }}</span
                  >：{{ e.note }}
                </li>
              </ul>
            </section>

            <section class="advice-section">
              <h3>对手范围与牌面结构</h3>
              <p>{{ advice.llm.boardAnalysis }}</p>
              <ul class="range-list">
                <li v-for="r in advice.opponentRanges" :key="r.userId">
                  <span class="range-name">{{ r.username }}</span
                  >：{{ r.rangeText }}
                  <span v-if="r.holdings.length > 0" class="range-holdings">
                    （{{ r.holdings.map((h) => h.pattern).join("、") }}）
                  </span>
                </li>
              </ul>
            </section>

            <section class="advice-section">
              <h3>阻挡牌效应</h3>
              <p>{{ advice.llm.blockerNotes }}</p>
            </section>
          </template>
        </template>

        <div v-else class="state-block">
          <p v-if="hint">{{ hint }}</p>
          <p v-else>仅在你行动时才能生成分析，现在可以先观察牌局。</p>
        </div>
      </div>

      <footer class="advice-disclaimer">AI 分析，仅供娱乐参考</footer>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { AdviceResult } from "../../stores/advice";

const props = defineProps<{
  advice: AdviceResult | null;
  loading: boolean;
  isMyTurn: boolean;
  hint: string | null;
}>();
defineEmits<{ close: []; refresh: [] }>();

const ACTION_LABELS: Record<string, string> = {
  fold: "弃牌",
  check: "过牌",
  call: "跟注",
  raise: "下注 / 加注",
  allin: "全下",
};

const PHASE_LABELS: Record<string, string> = {
  preflop: "翻前",
  flop: "翻牌",
  turn: "转牌",
  river: "河牌",
  showdown: "摊牌",
  settled: "已结算",
};

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

function phaseLabel(phase: string): string {
  return PHASE_LABELS[phase] ?? phase;
}

const equityText = computed(() => {
  const equity = props.advice?.metrics.equity;
  return equity == null ? "—" : `${(equity * 100).toFixed(1)}%`;
});

const callText = computed(() => {
  const odds = props.advice?.metrics.potOdds;
  return odds ? String(odds.toCall) : "0（可过牌）";
});

const requiredEquityText = computed(() => {
  const odds = props.advice?.metrics.potOdds;
  return odds ? `${(odds.requiredEquity * 100).toFixed(1)}%` : "—";
});

const generatedTime = computed(() => {
  const at = props.advice?.decisionPoint.generatedAt;
  if (!at) return "";
  return new Date(at).toLocaleTimeString("zh-CN", { hour12: false });
});
</script>

<style scoped>
.advice-overlay {
  position: fixed;
  inset: 0;
  background: rgba(4, 10, 7, 0.62);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  display: flex;
  align-items: stretch;
  justify-content: center;
  padding: 0.75rem;
  /* Below the action bar so the operation buttons stay reachable. */
  z-index: calc(var(--z-actionbar) - 5);
}
.advice-panel {
  display: flex;
  flex-direction: column;
  width: min(680px, 100%);
  max-height: calc(100dvh - 9.5rem);
  margin-bottom: 8.5rem;
  margin-top: 0.5rem;
  background: linear-gradient(
    170deg,
    rgba(26, 48, 36, 0.97),
    rgba(12, 28, 19, 0.98)
  );
  border: 1px solid var(--glass-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
}
.advice-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.9rem 1.1rem;
  border-bottom: 1px solid var(--glass-border);
}
.advice-header h2 {
  color: var(--gold);
  letter-spacing: 0.05em;
  font-size: var(--fs-lg);
}
.advice-header-actions {
  display: flex;
  gap: 0.5rem;
}
.btn-refresh,
.btn-close {
  min-height: 40px;
  padding: 0.4rem 0.9rem;
  border: 1px solid var(--glass-border);
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: var(--fs-sm);
  font-weight: 600;
  background: rgba(255, 255, 255, 0.1);
  color: var(--text-dim);
  transition: color var(--dur-fast);
}
.btn-refresh:hover:not(:disabled),
.btn-close:hover {
  color: var(--text);
}
.btn-refresh:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.advice-body {
  flex: 1;
  overflow-y: auto;
  padding: 1rem 1.1rem;
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}
.state-block {
  color: var(--text-dim);
  font-size: var(--fs-sm);
  padding: 2.2rem 0.5rem;
  text-align: center;
}
.stale-note {
  color: var(--text-faint);
  font-size: 0.62rem;
  padding: 0.45rem 0.6rem;
  border: 1px dashed var(--glass-border);
  border-radius: var(--radius-md);
}
.metrics-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.5rem;
}
.metric-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.2rem;
  padding: 0.6rem 0.35rem;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid var(--glass-border);
  border-radius: var(--radius-md);
}
.metric-value {
  color: var(--gold);
  font-weight: 700;
  font-size: var(--fs-md);
  font-variant-numeric: tabular-nums;
  text-align: center;
}
.metric-label {
  color: var(--text-dim);
  font-size: 0.6rem;
  text-align: center;
}
.degraded-note {
  color: var(--text-dim);
  font-size: var(--fs-sm);
  padding: 0.55rem 0.7rem;
  background: rgba(224, 82, 82, 0.12);
  border: 1px solid rgba(224, 82, 82, 0.3);
  border-radius: var(--radius-md);
}
.advice-section h3 {
  color: var(--gold);
  font-size: var(--fs-sm);
  margin-bottom: 0.35rem;
}
.advice-section p {
  color: var(--text);
  font-size: var(--fs-sm);
  line-height: 1.6;
}
.advice-section ul {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}
.advice-section li {
  color: var(--text);
  font-size: var(--fs-sm);
  line-height: 1.55;
  padding-left: 0.7rem;
  position: relative;
}
.advice-section li::before {
  content: "·";
  position: absolute;
  left: 0;
  color: var(--gold);
}
.gto-action {
  font-weight: 700;
}
.gto-frequency {
  color: var(--text-dim);
  font-weight: 400;
  font-size: 0.7rem;
  margin-left: 0.4rem;
}
.exploit-target,
.range-name {
  color: var(--gold);
  font-weight: 600;
}
.range-holdings {
  color: var(--text-dim);
  font-size: 0.68rem;
}
.advice-disclaimer {
  padding: 0.55rem 1.1rem;
  border-top: 1px solid var(--glass-border);
  color: var(--text-faint);
  font-size: 0.58rem;
  text-align: right;
}
@media (max-width: 640px) {
  .advice-overlay {
    padding: 0.4rem;
  }
  .advice-panel {
    max-height: calc(100dvh - 8.2rem);
    margin-bottom: 7.5rem;
  }
}
</style>
