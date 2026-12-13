<template>
  <div class="pot-display">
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
  color: var(--text);
}
.pot-label {
  font-size: var(--fs-xs);
  color: var(--text-3);
  letter-spacing: 0.14em;
}
.pot-amount {
  font-size: 1.25rem;
  font-weight: 700;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
</style>
