<template>
  <div class="pot-display">
    <div class="chip-stack" aria-hidden="true">
      <span class="chip chip-a"></span>
      <span class="chip chip-b"></span>
      <span class="chip chip-c"></span>
    </div>
    <span class="pot-label">底池</span>
    <span class="pot-amount">{{ displayAmount }}</span>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useCountUp } from "../../composables/useCountUp";

const props = defineProps<{ amount: number }>();
const displayAmount = useCountUp(computed(() => props.amount));
</script>

<style scoped>
.pot-display {
  display: flex;
  flex-direction: column;
  align-items: center;
  background: rgba(255, 255, 255, 0.94);
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  padding: 0.35rem 1rem;
  box-shadow: var(--shadow-sm);
  color: var(--text);
}
.chip-stack {
  position: relative;
  width: 32px;
  height: 18px;
  margin-bottom: 3px;
}
.chip {
  position: absolute;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 1px solid rgba(38, 41, 46, 0.16);
  box-shadow: 0 1px 3px rgba(30, 28, 24, 0.18);
}
.chip-a {
  left: 1px;
  top: 6px;
  background: linear-gradient(135deg, #c9c2b2, #a89f87);
}
.chip-b {
  left: 8px;
  top: 3px;
  background: linear-gradient(135deg, #ffffff, #dfe3e8);
}
.chip-c {
  left: 15px;
  top: 0;
  background: linear-gradient(135deg, #a9bfa4, #87a181);
}
.pot-label {
  font-size: var(--fs-xs);
  color: var(--text-3);
  letter-spacing: 0.08em;
}
.pot-amount {
  font-size: 1.15rem;
  font-weight: 600;
  color: var(--text);
}
</style>
