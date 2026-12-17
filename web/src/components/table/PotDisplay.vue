<template>
  <div class="pot-display">
    <span class="pot-label">底池</span>
    <span class="pot-amount">{{ formatChips(displayAmount) }}</span>
    <div v-if="pledgeGroups.length > 0" class="pot-pledges">
      <div
        v-for="group in pledgeGroups"
        :key="group.key"
        class="pot-pledge"
      >
        <span class="pledge-icon">{{ group.icon }}</span>
        <span class="pledge-name">{{ group.name }}</span>
        <span v-if="group.count > 1" class="pledge-count"
          >×{{ group.count }}</span
        >
        <span class="pledge-total">¥{{ formatChips(group.total) }}</span>
        <span class="pledge-owner">{{ group.pledgedByUsername }} 押</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useCountUp } from "../../composables/useCountUp";
import { formatChips } from "../../utils/format";
import type { PledgedItemInPot } from "../../stores/game";

const props = defineProps<{
  amount: number;
  pledgedItems?: PledgedItemInPot[];
}>();
const displayAmount = useCountUp(computed(() => props.amount));

interface PledgeGroup {
  key: string;
  icon: string;
  name: string;
  count: number;
  total: number;
  pledgedByUsername: string;
}

const pledgeGroups = computed<PledgeGroup[]>(() => {
  const groups = new Map<string, PledgeGroup>();
  for (const item of props.pledgedItems ?? []) {
    const key = `${item.pledgedByUserId}:${item.itemId}`;
    const existing = groups.get(key);
    if (existing) {
      existing.count += 1;
      existing.total += item.value;
    } else {
      groups.set(key, {
        key,
        icon: item.icon,
        name: item.name,
        count: 1,
        total: item.value,
        pledgedByUsername: item.pledgedByUsername,
      });
    }
  }
  return [...groups.values()];
});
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
.pot-pledges {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.3rem;
  margin-top: 0.3rem;
  max-width: min(320px, 60vw);
}
.pot-pledge {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  padding: 0.1rem 0.4rem;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  font-size: var(--fs-xs);
  color: var(--text-2);
  white-space: nowrap;
}
.pledge-icon {
  line-height: 1;
}
.pledge-name {
  color: var(--text);
}
.pledge-count {
  color: var(--accent);
  font-weight: 600;
}
.pledge-total {
  font-variant-numeric: tabular-nums;
}
.pledge-owner {
  color: var(--text-3);
}
@media (max-width: 768px) {
  .pot-pledges {
    flex-wrap: nowrap;
    max-width: 72vw;
    overflow-x: auto;
    justify-content: flex-start;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }
  .pot-pledges::-webkit-scrollbar {
    display: none;
  }
}
</style>
