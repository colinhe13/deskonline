<template>
  <div class="pot-display">
    <span class="pot-label"><GameIcon name="chips" />底池</span>
    <span class="pot-amount">{{ formatChips(displayAmount) }}</span>
    <details v-if="pledgeGroups.length > 0" class="pot-items">
      <summary>押物 ×{{ pledgedItems?.length }}</summary>
      <div class="pot-pledges">
        <div
          v-for="group in pledgeGroups"
          :key="group.key"
          class="pot-pledge"
          :class="{ reclaimable: group.isMineToReclaim }"
        >
          <span class="pledge-icon">{{ group.icon }}</span>
          <span class="pledge-name">{{ group.name }}</span>
          <span v-if="group.count > 1" class="pledge-count"
            >×{{ group.count }}</span
          >
          <span class="pledge-total">¥{{ formatChips(group.total) }}</span>
          <span class="pledge-owner">{{ group.pledgedByUsername }} 押</span>
          <span v-if="group.isMineToReclaim" class="reclaim-tag">可夺回</span>
          <span
            v-else-if="group.isTrophy && group.originalOwnerName"
            class="trophy-tag"
            >原主 {{ group.originalOwnerName }}</span
          >
        </div>
      </div>
    </details>
  </div>
</template>

<script setup lang="ts">
import GameIcon from "../common/GameIcon.vue";
import { computed } from "vue";
import { useCountUp } from "../../composables/useCountUp";
import { formatChips } from "../../utils/format";
import type { PledgedItemInPot } from "../../stores/game";

const props = defineProps<{
  amount: number;
  pledgedItems?: PledgedItemInPot[];
  myUserId?: string | null;
}>();
const displayAmount = useCountUp(computed(() => props.amount));

interface PledgeGroup {
  key: string;
  icon: string;
  name: string;
  count: number;
  total: number;
  pledgedByUsername: string;
  originalOwnerId: string | null;
  originalOwnerName?: string;
  isMineToReclaim: boolean;
  isTrophy: boolean;
}

const pledgeGroups = computed<PledgeGroup[]>(() => {
  const groups = new Map<string, PledgeGroup>();
  for (const item of props.pledgedItems ?? []) {
    const ownerId = item.originalOwnerId ?? null;
    const key = `${item.pledgedByUserId}:${item.itemId}:${ownerId ?? ""}`;
    const existing = groups.get(key);
    if (existing) {
      existing.count += 1;
      existing.total += item.value;
      if (!existing.originalOwnerName && item.originalOwnerName) {
        existing.originalOwnerName = item.originalOwnerName;
      }
    } else {
      groups.set(key, {
        key,
        icon: item.icon,
        name: item.name,
        count: 1,
        total: item.value,
        pledgedByUsername: item.pledgedByUsername,
        originalOwnerId: ownerId,
        originalOwnerName: item.originalOwnerName,
        isMineToReclaim:
          !!ownerId &&
          ownerId === props.myUserId &&
          item.pledgedByUserId !== props.myUserId,
        isTrophy: !!ownerId && item.pledgedByUserId !== item.originalOwnerId,
      });
    }
  }
  return [...groups.values()];
});
</script>

<style scoped>
.pot-display,
.pot-label {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: white;
  white-space: nowrap;
}
.pot-label {
  font-weight: 650;
  font-size: clamp(11px, 1.85cqw, 16px);
  gap: 4px;
}
.pot-label svg {
  color: #ffe555;
}
.pot-amount {
  color: #ffeb78;
  font-weight: 900;
  font-size: clamp(19px, min(4.2cqw, 6cqh), 40px);
  line-height: 1.12;
  letter-spacing: -0.04em;
}
.pot-items {
  font-size: 12px;
}
/* 展开清单在底池上方，查看押物时仍能读到公共牌和盲注。 */
.pot-items summary {
  position: absolute;
  top: 100%;
  left: 50%;
  transform: translateX(-50%);
  margin-top: 4px;
  cursor: pointer;
  background: #113352;
  color: #ffec94;
  padding: 4px 10px;
  border-radius: 24px;
}
.pot-pledges {
  display: grid;
  gap: 4px;
  background: var(--surface-2);
  position: absolute;
  bottom: calc(100% + 6px);
  box-shadow: 0 5px 16px #05264940;
  left: 50%;
  transform: translateX(-50%);
  border-radius: 16px;
  padding: 10px;
  max-height: calc(50cqh - 70px);
  width: max-content;
  max-width: 85cqw;
  overflow: auto;
  color: var(--text);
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
.pot-pledge.reclaimable {
  border-color: var(--accent);
  background: var(--accent-soft, var(--surface-2));
  box-shadow: 0 0 0 1px var(--accent);
}
.reclaim-tag {
  color: var(--accent);
  font-weight: 700;
}
.trophy-tag {
  color: var(--warn);
  font-weight: 600;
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
