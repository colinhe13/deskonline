<template>
  <div class="confirm-buyin">
    <div class="confirm-card">
      <h3><GameIcon name="chips" />{{ title || "确认带入金额" }}</h3>
      <p class="range-hint">
        范围 {{ formatChips(minBuyIn) }} - {{ formatChips(maxBuyIn) }}
      </p>
      <input
        type="range"
        :min="minBuyIn"
        :max="maxBuyIn"
        :step="step"
        v-model.number="amount"
        class="slider"
        aria-label="带入金额滑块"
      />
      <div class="quick-row">
        <button
          type="button"
          class="quick-btn"
          :class="{ active: amount === minBuyIn }"
          @click="amount = minBuyIn"
        >
          最小 {{ formatChips(minBuyIn) }}
        </button>
        <button
          type="button"
          class="quick-btn"
          :class="{ active: amount === midBuyIn }"
          @click="amount = midBuyIn"
        >
          中间 {{ formatChips(midBuyIn) }}
        </button>
        <button
          type="button"
          class="quick-btn"
          :class="{ active: amount === maxBuyIn }"
          @click="amount = maxBuyIn"
        >
          最大 {{ formatChips(maxBuyIn) }}
        </button>
      </div>
      <div class="amount-row">
        <input
          type="number"
          :min="minBuyIn"
          :max="maxBuyIn"
          v-model.number="amount"
          class="amount-input"
          aria-label="带入金额"
        />
        <button
          class="confirm-btn play-cta"
          :disabled="!valid"
          @click="confirm"
        >
          {{ submitLabel || "确认带入"
          }}{{ valid ? ` ${formatChips(amount)}` : "" }}
        </button>
      </div>
      <p v-if="!valid" class="error">
        金额需在 {{ formatChips(minBuyIn) }} - {{ formatChips(maxBuyIn) }} 之间
      </p>
      <button
        v-if="bailoutEligible"
        type="button"
        class="bailout-btn"
        @click="emit('claim-bailout')"
      >
        领取今日低保 (+{{ formatChips(bailoutAmount ?? 50000) }})
        <span v-if="bailoutRemaining !== undefined" class="bailout-remaining">
          （今日剩余 {{ bailoutRemaining }} 次）
        </span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import GameIcon from "../common/GameIcon.vue";
import { ref, computed } from "vue";
import { formatChips } from "../../utils/format";

const props = defineProps<{
  minBuyIn: number;
  maxBuyIn: number;
  title?: string;
  submitLabel?: string;
  bailoutEligible?: boolean;
  bailoutAmount?: number;
  bailoutRemaining?: number;
}>();
const emit = defineEmits<{ confirm: [amount: number]; "claim-bailout": [] }>();

const amount = ref(props.minBuyIn);
const midBuyIn = computed(() =>
  Math.round((props.minBuyIn + props.maxBuyIn) / 2),
);
const step = computed(() => {
  if (props.maxBuyIn - props.minBuyIn >= 10000) return 500;
  return Math.max(1, Math.floor((props.maxBuyIn - props.minBuyIn) / 100));
});
const valid = computed(
  () =>
    Number.isInteger(amount.value) &&
    amount.value >= props.minBuyIn &&
    amount.value <= props.maxBuyIn,
);

function confirm() {
  if (valid.value) emit("confirm", amount.value);
}
</script>

<style scoped>
.confirm-buyin {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: var(--z-actionbar);
  max-height: 82dvh;
  overflow: auto;
  background: var(--surface-glass);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border-top: 1px solid var(--border);
  padding: 1rem;
  padding-bottom: calc(1rem + env(safe-area-inset-bottom));
  display: flex;
  justify-content: center;
  animation: sheet-in 0.35s var(--ease-out) both;
}
@keyframes sheet-in {
  from {
    opacity: 0;
    transform: translateY(100%);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
.confirm-card {
  width: 100%;
  max-width: 420px;
  color: var(--text);
  text-align: center;
}
.confirm-card h3 svg {
  color: var(--accent);
}
.confirm-card h3 {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-bottom: 0.25rem;
  letter-spacing: 0.02em;
  font-weight: 800;
}
.range-hint {
  font-size: var(--fs-sm);
  color: var(--text-3);
  margin-bottom: 0.75rem;
}
.slider {
  width: 100%;
  height: 36px;
  border-block: 16px solid transparent;
  background-clip: content-box;
  cursor: pointer;
}
.slider::-webkit-slider-thumb {
  background: var(--accent);
}
.slider::-moz-range-thumb {
  background: var(--accent);
}
.quick-row {
  display: flex;
  gap: 0.4rem;
  justify-content: center;
  margin-bottom: 0.65rem;
  align-items: stretch;
}
.quick-btn {
  min-height: 44px;
  flex: 1;
  padding: 4px;
  border-radius: var(--radius-pill);
  border: none;
  background: transparent;
  color: var(--text-2);
  font-size: var(--fs-xs);
  cursor: pointer;
  transition:
    background var(--dur-fast),
    color var(--dur-fast),
    border-color var(--dur-fast);
}
.quick-btn:hover {
  color: var(--text);
  background: var(--bg-1);
}
.quick-btn.active {
  background: var(--accent-soft);
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}
.amount-row {
  display: flex;
  gap: 0.5rem;
  justify-content: center;
  align-items: center;
}
.amount-input {
  width: min(32vw, 135px);
  font-weight: 700;
  padding: 0.55rem;
  border-radius: var(--radius-md);
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--text);
  font-size: var(--fs-md);
  text-align: center;
  transition:
    border-color var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-fast) var(--ease-out);
}
.amount-input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}
.confirm-btn {
  flex: 1;
  font-size: clamp(14px, 4vw, 18px);
  min-height: 48px;
  padding: 8px;
}
.confirm-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.error {
  color: var(--danger);
  font-size: var(--fs-sm);
  margin-top: 0.5rem;
}
.bailout-btn {
  margin-top: 0.7rem;
  min-height: 40px;
  padding: 0.4rem 1rem;
  border: none;
  border-radius: var(--radius-pill);
  background: var(--btn-solid);
  color: var(--on-solid);
  font-size: var(--fs-sm);
  font-weight: 600;
  cursor: pointer;
}
.bailout-remaining {
  color: inherit;
  opacity: 0.85;
  font-size: var(--fs-xs);
  font-weight: 400;
}
</style>
